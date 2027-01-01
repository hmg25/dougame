import fs from 'node:fs';
import path from 'node:path';
import { ghApiJson } from './lib/github-fetch';
import { ingestGitHubRepo, type IngestOutcome } from './lib/ingest';
import { loadLocalEnv } from './lib/load-env';
import { closeSharedBrowser } from './lib/smoke-test';

loadLocalEnv();

interface SourcesConfig {
  searchQueries: string[];
  seedRepos: Array<{
    repo: string;
    type: 'single' | 'monorepo';
    subpaths?: string[];
  }>;
  blockedRepos: string[];
  nonGameNamePatterns: string[];
}

function parseArgs(argv: string[]) {
  const args = new Set(argv);
  const limitIdx = argv.indexOf('--limit');
  const limit = limitIdx !== -1 && argv[limitIdx + 1] ? Number(argv[limitIdx + 1]) : 25;
  return {
    useSeed: args.has('--seed'),
    useSearch: args.has('--search') || !args.has('--seed'),
    dryRun: args.has('--dry-run'),
    force: args.has('--force'),
    limit: Number.isFinite(limit) && limit > 0 ? limit : 25,
  };
}

async function searchGitHubRepos(queries: string[], blocked: Set<string>, namePatterns: string[]): Promise<string[]> {
  const found = new Set<string>();
  const patRe = new RegExp(namePatterns.join('|'), 'i');

  for (const q of queries) {
    try {
      console.log(`[search] Querying GitHub: ${q}`);
      const data = await ghApiJson<{ items?: Array<{ full_name: string; description?: string; archived?: boolean; fork?: boolean }> }>(
        `search/repositories?q=${encodeURIComponent(q)}&sort=updated&order=desc&per_page=20`
      );
      for (const item of data.items || []) {
        if (item.archived || item.fork) continue;
        if (blocked.has(item.full_name.toLowerCase())) continue;
        const repoName = item.full_name.split('/')[1] || '';
        if (patRe.test(repoName)) continue;
        found.add(item.full_name);
      }
    } catch (err) {
      console.warn(`[search] Query "${q}" failed:`, err instanceof Error ? err.message : err);
    }
  }
  return Array.from(found);
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const sourcesPath = path.resolve(process.cwd(), 'data/sources.json');
  const sources = JSON.parse(fs.readFileSync(sourcesPath, 'utf-8')) as SourcesConfig;

  const blocked = new Set(sources.blockedRepos.map((r) => r.toLowerCase()));
  const allOutcomes: IngestOutcome[] = [];
  let importedCount = 0;

  try {
    if (opts.useSeed) {
      console.log(`[discover] Processing ${sources.seedRepos.length} curated seed repos (limit=${opts.limit})...`);
      for (const seed of sources.seedRepos) {
        if (importedCount >= opts.limit) break;
        const res = await ingestGitHubRepo(seed.repo, seed.subpaths, {
          dryRun: opts.dryRun,
          force: opts.force,
        });
        for (const item of res) {
          allOutcomes.push(item);
          if (item.status === 'imported') importedCount++;
        }
      }
    }

    if (opts.useSearch && importedCount < opts.limit) {
      const discovered = await searchGitHubRepos(sources.searchQueries, blocked, sources.nonGameNamePatterns);
      console.log(`[discover] GitHub search found ${discovered.length} candidate repos.`);
      for (const repo of discovered) {
        if (importedCount >= opts.limit) break;
        const res = await ingestGitHubRepo(repo, undefined, {
          dryRun: opts.dryRun,
          force: opts.force,
        });
        for (const item of res) {
          allOutcomes.push(item);
          if (item.status === 'imported') importedCount++;
        }
      }
    }
  } finally {
    await closeSharedBrowser();
  }

  const imported = allOutcomes.filter((o) => o.status === 'imported');
  const skipped = allOutcomes.filter((o) => o.status === 'skipped');
  const failed = allOutcomes.filter((o) => o.status === 'failed');

  console.log('\n=== Discovery Summary ===');
  console.log(`Imported: ${imported.length} | Skipped: ${skipped.length} | Failed: ${failed.length}`);
  if (imported.length > 0) {
    console.log('Imported games:');
    for (const g of imported) {
      console.log(`  + ${g.slug} (${g.entry?.title}) [${g.entry?.category}]`);
    }
  }
  if (failed.length > 0) {
    console.log('Failed candidates:');
    for (const f of failed) {
      console.log(`  x ${f.slug}: ${f.reason}`);
    }
  }

  // Write summary file for GitHub Actions PR body
  if (process.env.GITHUB_STEP_SUMMARY) {
    const lines = [
      `## DouGame Auto-Discovery Summary`,
      `- **Imported**: ${imported.length}`,
      `- **Skipped**: ${skipped.length}`,
      `- **Failed**: ${failed.length}`,
      '',
      ...imported.map((g) => `- **${g.entry?.title}** (\`${g.slug}\`) — ${g.entry?.category} — ${g.entry?.sourceUrl}`),
    ];
    fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, lines.join('\n') + '\n');
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
