import AdmZip from 'adm-zip';
import fs from 'node:fs';
import path from 'node:path';
import type { GameCategoryId } from '../src/types/game';
import { ingestGitHubRepo, ingestLocalBundle } from './lib/ingest';
import { loadLocalEnv } from './lib/load-env';
import { closeSharedBrowser } from './lib/smoke-test';

loadLocalEnv();

function getFlag(argv: string[], name: string): string | undefined {
  const idx = argv.indexOf(name);
  return idx !== -1 && argv[idx + 1] && !argv[idx + 1].startsWith('--') ? argv[idx + 1] : undefined;
}

function parseGitHubTarget(input: string): { repo: string; subpath?: string } | null {
  const mTree = input.match(/^https?:\/\/github\.com\/([^/]+\/[^/]+)\/tree\/[^/]+\/(.+?)\/?$/i);
  if (mTree) return { repo: mTree[1], subpath: mTree[2] };

  const mRepo = input.match(/^https?:\/\/github\.com\/([^/]+\/[^/]+?)(?:\.git)?\/?$/i);
  if (mRepo) return { repo: mRepo[1] };

  if (/^[a-zA-Z0-9_.-]+\/[a-zA-Z0-9_.-]+$/.test(input)) {
    return { repo: input };
  }
  return null;
}

function findIndexRoot(dir: string): string | null {
  if (fs.existsSync(path.join(dir, 'index.html'))) return dir;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory() && !entry.name.startsWith('.') && entry.name !== '__MACOSX') {
      const sub = path.join(dir, entry.name);
      if (fs.existsSync(path.join(sub, 'index.html'))) return sub;
    }
  }
  return null;
}

async function main() {
  const argv = process.argv.slice(2);
  const target = argv.find((a) => !a.startsWith('--'));
  if (!target) {
    console.error(
      'Usage: npm run import -- <github-url | owner/repo | zip-url | local-dir | local.zip> [--subpath path] [--title "名称"] [--category decompress|craft|puzzle|arcade|simulation|creative] [--slug custom-slug] [--featured] [--dry-run] [--force]'
    );
    process.exit(1);
  }

  const subpathArg = getFlag(argv, '--subpath');
  const titleOverride = getFlag(argv, '--title');
  const summaryOverride = getFlag(argv, '--summary');
  const categoryOverride = getFlag(argv, '--category') as GameCategoryId | undefined;
  const slugOverride = getFlag(argv, '--slug');
  const authorOverride = getFlag(argv, '--author');
  const dryRun = argv.includes('--dry-run');
  const force = argv.includes('--force');
  const featured = argv.includes('--featured');

  try {
    const ghTarget = parseGitHubTarget(target);
    if (ghTarget) {
      const subpaths = subpathArg ? [subpathArg] : ghTarget.subpath ? [ghTarget.subpath] : undefined;
      const outcomes = await ingestGitHubRepo(ghTarget.repo, subpaths, {
        dryRun,
        force,
        titleOverride,
        summaryOverride,
        categoryOverride,
        slugOverride,
        featured,
      });
      console.log(JSON.stringify(outcomes, null, 2));
      if (!outcomes.some((o) => o.status === 'imported')) {
        process.exitCode = 1;
      }
      return;
    }

    // Remote ZIP URL
    if (/^https?:\/\/.+\.zip(\?.*)?$/i.test(target)) {
      const tmpZipDir = path.resolve(process.cwd(), '.tmp-games/_zip_import');
      fs.rmSync(tmpZipDir, { recursive: true, force: true });
      fs.mkdirSync(tmpZipDir, { recursive: true });

      const res = await fetch(target);
      if (!res.ok) throw new Error(`Failed to download ZIP (${res.status})`);
      const buf = Buffer.from(await res.arrayBuffer());
      const zip = new AdmZip(buf);
      zip.extractAllTo(tmpZipDir, true);

      const gameRoot = findIndexRoot(tmpZipDir);
      if (!gameRoot) throw new Error('No index.html found in downloaded ZIP');

      const slug =
        slugOverride ||
        path
          .basename(new URL(target).pathname, '.zip')
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '-');

      const outcome = await ingestLocalBundle({
        sourceDir: gameRoot,
        slug,
        title: titleOverride,
        summary: summaryOverride,
        category: categoryOverride,
        author: authorOverride,
        sourceUrl: target,
        dryRun,
        featured,
      });
      console.log(JSON.stringify(outcome, null, 2));
      if (outcome.status !== 'imported') process.exitCode = 1;
      return;
    }

    // Local ZIP or local directory
    const absTarget = path.resolve(target);
    if (!fs.existsSync(absTarget)) {
      throw new Error(`Target does not exist: ${target}`);
    }

    let sourceDir = absTarget;
    if (fs.statSync(absTarget).isFile() && absTarget.endsWith('.zip')) {
      const tmpZipDir = path.resolve(process.cwd(), '.tmp-games/_local_zip');
      fs.rmSync(tmpZipDir, { recursive: true, force: true });
      fs.mkdirSync(tmpZipDir, { recursive: true });
      const zip = new AdmZip(absTarget);
      zip.extractAllTo(tmpZipDir, true);
      const found = findIndexRoot(tmpZipDir);
      if (!found) throw new Error('No index.html found inside local ZIP');
      sourceDir = found;
    }

    const slug =
      slugOverride ||
      path
        .basename(absTarget, '.zip')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-');

    const outcome = await ingestLocalBundle({
      sourceDir,
      slug,
      title: titleOverride,
      summary: summaryOverride,
      category: categoryOverride,
      author: authorOverride,
      dryRun,
      featured,
    });
    console.log(JSON.stringify(outcome, null, 2));
    if (outcome.status !== 'imported') process.exitCode = 1;
  } finally {
    await closeSharedBrowser();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
