import fs from 'node:fs';
import path from 'node:path';
import type { GameCategoryId, GameEntry } from '../../src/types/game';
import { classifyGame } from './classify';
import { inspectAndInjectShim } from './dy-shim-inject';
import {
  detectGameRoots,
  downloadGameFromGitHub,
  fetchReadmeText,
  fetchRepoMetadata,
  fetchRepoTree,
  type RepoMetadata,
} from './github-fetch';
import { uploadGameBundleToR2 } from './r2-upload';
import { smokeTestAndCapture } from './smoke-test';

const GAMES_DIR = path.resolve(process.cwd(), 'data/games');
const TMP_DIR = path.resolve(process.cwd(), '.tmp-games');

const GENERIC_SUBDIRS = new Set(['web', 'game', 'dist', 'public', 'src', 'h5', 'app', 'build']);

export function makeSlug(repoFullName: string, subpath?: string): string {
  const [owner, repo] = repoFullName.split('/');
  const leaf = subpath ? subpath.split('/').pop() || '' : '';
  const base =
    leaf && !GENERIC_SUBDIRS.has(leaf.toLowerCase())
      ? `${owner}-${leaf}`
      : `${owner}-${repo}`;
  return base
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
}

export function existingSlugs(): Set<string> {
  if (!fs.existsSync(GAMES_DIR)) return new Set();
  return new Set(
    fs
      .readdirSync(GAMES_DIR)
      .filter((f) => f.endsWith('.json'))
      .map((f) => f.replace(/\.json$/, ''))
  );
}

export function existingSourceKeys(): Set<string> {
  const set = new Set<string>();
  if (!fs.existsSync(GAMES_DIR)) return set;
  for (const file of fs.readdirSync(GAMES_DIR)) {
    if (!file.endsWith('.json')) continue;
    try {
      const g = JSON.parse(fs.readFileSync(path.join(GAMES_DIR, file), 'utf-8')) as GameEntry;
      set.add(`${g.sourceRepo.toLowerCase()}::${(g.sourceSubpath || '').toLowerCase()}`);
    } catch {}
  }
  return set;
}

export interface IngestOptions {
  dryRun?: boolean;
  force?: boolean;
  titleOverride?: string;
  summaryOverride?: string;
  categoryOverride?: GameCategoryId;
  slugOverride?: string;
  featured?: boolean;
  featuredOrder?: number;
  featuredNote?: string;
  skipSmokeTest?: boolean;
}

export interface IngestOutcome {
  slug: string;
  status: 'imported' | 'skipped' | 'failed';
  reason?: string;
  entry?: GameEntry;
}

export async function ingestGitHubRepo(
  repoFullName: string,
  explicitSubpaths?: string[],
  opts: IngestOptions = {}
): Promise<IngestOutcome[]> {
  const outcomes: IngestOutcome[] = [];
  const knownSources = existingSourceKeys();

  let meta: RepoMetadata;
  try {
    meta = await fetchRepoMetadata(repoFullName);
  } catch (err) {
    return [{ slug: makeSlug(repoFullName), status: 'failed', reason: `Repo fetch failed: ${err}` }];
  }

  let sha = '';
  let tree;
  try {
    const t = await fetchRepoTree(meta.fullName, meta.defaultBranch);
    sha = t.sha;
    tree = t.tree;
  } catch (err) {
    return [{ slug: makeSlug(meta.fullName), status: 'failed', reason: `Tree fetch failed: ${err}` }];
  }

  const targetRoots: string[] = [];
  if (explicitSubpaths && explicitSubpaths.length > 0) {
    for (const sp of explicitSubpaths) {
      const found = detectGameRoots(tree, sp);
      targetRoots.push(...found);
    }
  } else {
    targetRoots.push(...detectGameRoots(tree));
  }

  if (targetRoots.length === 0) {
    return [{ slug: makeSlug(meta.fullName), status: 'skipped', reason: 'No playable index.html found' }];
  }

  for (const gameRoot of targetRoots) {
    const sourceKey = `${meta.fullName.toLowerCase()}::${gameRoot.toLowerCase()}`;
    const slug = opts.slugOverride && targetRoots.length === 1 ? opts.slugOverride : makeSlug(meta.fullName, gameRoot || undefined);

    if (!opts.force && knownSources.has(sourceKey)) {
      outcomes.push({ slug, status: 'skipped', reason: 'Already in catalog' });
      continue;
    }

    const workDir = path.join(TMP_DIR, slug);
    const coverPath = path.join(TMP_DIR, 'covers', `${slug}.jpg`);

    try {
      console.log(`  [ingest] Fetching ${meta.fullName}${gameRoot ? '/' + gameRoot : ''} -> ${slug}`);
      const dl = await downloadGameFromGitHub({
        repoFullName: meta.fullName,
        branch: meta.defaultBranch,
        tree,
        gameRoot,
        outDir: workDir,
      });

      const shimInfo = inspectAndInjectShim(workDir, slug);
      const readme = await fetchReadmeText(meta.fullName, meta.defaultBranch, gameRoot || undefined);

      const classified = await classifyGame({
        slug,
        repoFullName: meta.fullName,
        subpath: gameRoot || undefined,
        htmlTitle: shimInfo.htmlTitle,
        repoDescription: meta.description,
        readmeExcerpt: readme,
      });

      if (classified.rejected) {
        outcomes.push({ slug, status: 'skipped', reason: classified.rejected });
        continue;
      }

      if (!opts.skipSmokeTest) {
        console.log(`  [smoke] Running Playwright check for ${slug} (${shimInfo.orientation})...`);
        const smoke = await smokeTestAndCapture({
          gameDir: workDir,
          slug,
          orientation: shimInfo.orientation,
          coverOutPath: coverPath,
        });

        if (!smoke.ok) {
          outcomes.push({
            slug,
            status: 'failed',
            reason: `Smoke test failed: ${smoke.errors.join('; ')}`,
          });
          continue;
        }
      }

      console.log(`  [r2] Uploading ${dl.fileCount} files (${Math.round(dl.totalBytes / 1024)} KB) for ${slug}${opts.dryRun ? ' [DRY RUN]' : ''}...`);
      const uploaded = await uploadGameBundleToR2({
        slug,
        gameDir: workDir,
        coverPath,
        dryRun: opts.dryRun,
      });

      const sourceUrl = gameRoot
        ? `${meta.htmlUrl}/tree/${encodeURIComponent(meta.defaultBranch)}/${gameRoot}`
        : meta.htmlUrl;

      const entry: GameEntry = {
        slug,
        title: opts.titleOverride || classified.title,
        summary: opts.summaryOverride || classified.summary,
        category: opts.categoryOverride || classified.category,
        tags: classified.tags,
        orientation: shimInfo.orientation,
        isDouyinXiaozhan: shimInfo.isDouyinXiaozhan,
        customDetailEntryButton: shimInfo.isDouyinXiaozhan ? shimInfo.customDetailEntryButton : undefined,
        playUrl: uploaded.playUrl,
        coverUrl: uploaded.coverUrl,
        sourceRepo: meta.fullName,
        sourceUrl,
        sourceSubpath: gameRoot || undefined,
        sourceCommit: sha.slice(0, 12),
        author: meta.owner,
        authorUrl: meta.ownerUrl,
        license: meta.license,
        stars: meta.stars,
        featured: opts.featured,
        featuredOrder: opts.featuredOrder,
        featuredNote: opts.featuredNote,
        addedAt: new Date().toISOString(),
        updatedAt: meta.pushedAt,
        bundleSizeKb: Math.max(1, Math.round(dl.totalBytes / 1024)),
      };

      fs.mkdirSync(GAMES_DIR, { recursive: true });
      fs.writeFileSync(path.join(GAMES_DIR, `${slug}.json`), JSON.stringify(entry, null, 2) + '\n', 'utf-8');
      knownSources.add(sourceKey);

      console.log(`  [ok] Imported ${entry.title} (${slug}) -> ${entry.category}`);
      outcomes.push({ slug, status: 'imported', entry });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      console.warn(`  [fail] ${slug}: ${msg}`);
      outcomes.push({ slug, status: 'failed', reason: msg });
    }
  }

  return outcomes;
}

export async function ingestLocalBundle(opts: {
  sourceDir: string;
  slug: string;
  title?: string;
  summary?: string;
  category?: GameCategoryId;
  author?: string;
  sourceUrl?: string;
  license?: string;
  dryRun?: boolean;
  featured?: boolean;
  featuredOrder?: number;
}): Promise<IngestOutcome> {
  const workDir = path.join(TMP_DIR, opts.slug);
  const coverPath = path.join(TMP_DIR, 'covers', `${opts.slug}.jpg`);

  fs.rmSync(workDir, { recursive: true, force: true });
  fs.cpSync(opts.sourceDir, workDir, {
    recursive: true,
    filter: (src) => {
      const rel = path.relative(opts.sourceDir, src);
      if (!rel) return true;
      return !/(^|\/)(\.git|\.github|\.dy|node_modules|tests?|qa|docs?|screenshots?|legacy|tools)(\/|$)/i.test(
        rel.split(path.sep).join('/')
      );
    },
  });

  const shimInfo = inspectAndInjectShim(workDir, opts.slug);
  const classified = await classifyGame({
    slug: opts.slug,
    repoFullName: `${opts.author || 'community'}/${opts.slug}`,
    htmlTitle: shimInfo.htmlTitle,
  });

  const smoke = await smokeTestAndCapture({
    gameDir: workDir,
    slug: opts.slug,
    orientation: shimInfo.orientation,
    coverOutPath: coverPath,
  });

  if (!smoke.ok) {
    return { slug: opts.slug, status: 'failed', reason: smoke.errors.join('; ') };
  }

  const uploaded = await uploadGameBundleToR2({
    slug: opts.slug,
    gameDir: workDir,
    coverPath,
    dryRun: opts.dryRun,
  });

  const entry: GameEntry = {
    slug: opts.slug,
    title: opts.title || classified.title,
    summary: opts.summary || classified.summary,
    category: opts.category || classified.category,
    tags: classified.tags,
    orientation: shimInfo.orientation,
    isDouyinXiaozhan: shimInfo.isDouyinXiaozhan,
    customDetailEntryButton: shimInfo.isDouyinXiaozhan ? shimInfo.customDetailEntryButton : undefined,
    playUrl: uploaded.playUrl,
    coverUrl: uploaded.coverUrl,
    sourceRepo: opts.sourceUrl ? opts.sourceUrl.replace(/^https?:\/\/github\.com\//, '') : `community/${opts.slug}`,
    sourceUrl: opts.sourceUrl || 'https://github.com/hmg25/dougame',
    author: opts.author || 'community',
    authorUrl: opts.author ? `https://github.com/${opts.author}` : 'https://github.com/hmg25/dougame',
    license: opts.license || 'Unspecified',
    stars: 0,
    featured: opts.featured,
    featuredOrder: opts.featuredOrder,
    addedAt: new Date().toISOString(),
  };

  fs.mkdirSync(GAMES_DIR, { recursive: true });
  fs.writeFileSync(path.join(GAMES_DIR, `${opts.slug}.json`), JSON.stringify(entry, null, 2) + '\n', 'utf-8');
  return { slug: opts.slug, status: 'imported', entry };
}
