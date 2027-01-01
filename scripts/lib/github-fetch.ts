import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

export interface RepoMetadata {
  fullName: string;
  owner: string;
  ownerUrl: string;
  name: string;
  htmlUrl: string;
  description: string;
  license: string;
  stars: number;
  defaultBranch: string;
  archived: boolean;
  pushedAt: string;
}

export interface TreeEntry {
  path: string;
  type: 'blob' | 'tree';
  size?: number;
  sha: string;
}

const SKIP_DIR_RE =
  /(^|\/)(\.git|\.github|\.dy|\.vscode|\.idea|node_modules|tests?|qa|docs?|screenshots?|previews?|research|skills|tools|legacy|__pycache__)(\/|$)/i;

const SKIP_EXT_RE =
  /\.(mp4|mov|avi|mkv|zip|tar|gz|7z|rar|psd|ai|blend|fbx|exe|dmg|apk|ipa|md|py|sh|bat|ps1|yml|yaml|lock|ts|tsx|map)$/i;

const MAX_SINGLE_FILE_BYTES = 10 * 1024 * 1024; // 10 MB per asset
const MAX_TOTAL_BUNDLE_BYTES = 28 * 1024 * 1024; // 28 MB per game

let cachedToken: string | null | undefined;

export function getGitHubToken(): string | null {
  if (cachedToken !== undefined) return cachedToken;
  if (process.env.GITHUB_TOKEN) {
    cachedToken = process.env.GITHUB_TOKEN.trim();
    return cachedToken;
  }
  try {
    const out = execSync('gh auth token', { encoding: 'utf-8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
    cachedToken = out || null;
    return cachedToken;
  } catch {
    cachedToken = null;
    return null;
  }
}

async function fetchWithTimeout(url: string, init: RequestInit = {}, timeoutMs = 15000): Promise<Response> {
  let lastErr: unknown;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await fetch(url, { ...init, signal: AbortSignal.timeout(timeoutMs) });
      return res;
    } catch (err) {
      lastErr = err;
    }
  }
  throw lastErr;
}

export async function ghApiJson<T>(endpoint: string): Promise<T> {
  const token = getGitHubToken();
  const headers: Record<string, string> = {
    accept: 'application/vnd.github+json',
    'user-agent': 'DouGame-Collector/1.0',
  };
  if (token) headers.authorization = `Bearer ${token}`;

  const url = endpoint.startsWith('http') ? endpoint : `https://api.github.com/${endpoint.replace(/^\//, '')}`;
  const res = await fetchWithTimeout(url, { headers }, 20000);
  if (!res.ok) {
    const body = await res.text().catch(() => '');
    throw new Error(`GitHub API ${res.status} for ${endpoint}: ${body.slice(0, 200)}`);
  }
  return (await res.json()) as T;
}

export async function fetchRepoMetadata(repoFullName: string): Promise<RepoMetadata> {
  const data = await ghApiJson<any>(`repos/${repoFullName}`);
  return {
    fullName: data.full_name,
    owner: data.owner?.login || repoFullName.split('/')[0],
    ownerUrl: data.owner?.html_url || `https://github.com/${repoFullName.split('/')[0]}`,
    name: data.name,
    htmlUrl: data.html_url,
    description: data.description || '',
    license: data.license?.spdx_id || 'Unspecified',
    stars: Number(data.stargazers_count) || 0,
    defaultBranch: data.default_branch || 'main',
    archived: Boolean(data.archived),
    pushedAt: data.pushed_at || new Date().toISOString(),
  };
}

export async function fetchRepoTree(repoFullName: string, branch: string): Promise<{ sha: string; tree: TreeEntry[] }> {
  const data = await ghApiJson<{ sha: string; tree: TreeEntry[] }>(
    `repos/${repoFullName}/git/trees/${encodeURIComponent(branch)}?recursive=1`
  );
  return { sha: data.sha, tree: data.tree || [] };
}

export async function fetchReadmeText(repoFullName: string, branch: string, subpath?: string): Promise<string> {
  const candidates = subpath
    ? [`${subpath}/README.md`, `${subpath}/readme.md`]
    : ['README.md', 'readme.md'];

  for (const file of candidates) {
    const url = `https://raw.githubusercontent.com/${repoFullName}/${encodeURIComponent(branch)}/${file}`;
    try {
      const res = await fetchWithTimeout(url, {}, 12000);
      if (res.ok) {
        return (await res.text()).slice(0, 4000);
      }
    } catch {}
  }
  return '';
}

export function detectGameRoots(tree: TreeEntry[], explicitSubpath?: string): string[] {
  const blobs = tree.filter((e) => e.type === 'blob');

  if (explicitSubpath !== undefined) {
    const norm = explicitSubpath.replace(/^\/+|\/+$/g, '');
    const expected = norm ? `${norm}/index.html` : 'index.html';
    if (blobs.some((b) => b.path === expected)) {
      return [norm];
    }
    // Check nested game/index.html or dist/index.html inside explicitSubpath
    for (const sub of ['game', 'dist', 'public', 'web']) {
      const candidate = norm ? `${norm}/${sub}` : sub;
      if (blobs.some((b) => b.path === `${candidate}/index.html`)) {
        return [candidate];
      }
    }
    return [];
  }

  // Root index.html?
  if (blobs.some((b) => b.path === 'index.html')) {
    // Check if this is actually a multi-game shelf like pocket-4399-douyin (games/*/index.html)
    const subGames = blobs
      .map((b) => b.path)
      .filter((p) => /^games\/[^/]+\/index\.html$/.test(p))
      .map((p) => p.replace(/\/index\.html$/, ''));
    if (subGames.length >= 2) {
      return subGames;
    }
    return [''];
  }

  // Common single-game nested paths
  for (const nested of ['game', 'dist', 'web', 'h5', 'src']) {
    if (blobs.some((b) => b.path === `${nested}/index.html`)) {
      return [nested];
    }
  }

  // Discover up to 10 sub-games under games/*
  const discovered = blobs
    .map((b) => b.path)
    .filter((p) => !SKIP_DIR_RE.test(p) && /(^|\/)index\.html$/.test(p))
    .map((p) => p.replace(/(^|\/)index\.html$/, ''))
    .filter((dir) => dir.split('/').length <= 3);

  return Array.from(new Set(discovered)).slice(0, 10);
}

async function downloadFile(url: string, destPath: string): Promise<number> {
  const res = await fetchWithTimeout(url, {}, 45000);
  if (!res.ok) throw new Error(`HTTP ${res.status} fetching ${url}`);
  const buf = Buffer.from(await res.arrayBuffer());
  fs.mkdirSync(path.dirname(destPath), { recursive: true });
  fs.writeFileSync(destPath, buf);
  return buf.length;
}

export async function downloadGameFromGitHub(opts: {
  repoFullName: string;
  branch: string;
  tree: TreeEntry[];
  gameRoot: string;
  outDir: string;
}): Promise<{ fileCount: number; totalBytes: number }> {
  const { repoFullName, branch, tree, gameRoot, outDir } = opts;
  const prefix = gameRoot ? `${gameRoot}/` : '';

  fs.rmSync(outDir, { recursive: true, force: true });
  fs.mkdirSync(outDir, { recursive: true });

  const candidates = tree.filter((entry) => {
    if (entry.type !== 'blob') return false;
    if (prefix && !entry.path.startsWith(prefix)) return false;
    const rel = prefix ? entry.path.slice(prefix.length) : entry.path;
    if (!rel) return false;
    if (SKIP_DIR_RE.test(rel)) return false;
    if (SKIP_EXT_RE.test(rel)) return false;
    if ((entry.size || 0) > MAX_SINGLE_FILE_BYTES) return false;
    // Skip nested sub-games if downloading root
    if (!prefix && /^games\/[^/]+\//.test(rel)) return false;
    return true;
  });

  // Also include shared/ if gameRoot is nested (e.g. games/01-power-wash referencing ../../shared/)
  let sharedEntries: TreeEntry[] = [];
  const indexEntry = candidates.find((c) => (prefix ? c.path.slice(prefix.length) : c.path) === 'index.html');
  if (!indexEntry) {
    throw new Error(`No index.html found under ${repoFullName}/${gameRoot}`);
  }

  let totalBytes = 0;
  let fileCount = 0;

  // Download index.html first to inspect relative ../ references
  const rawBase = `https://raw.githubusercontent.com/${repoFullName}/${encodeURIComponent(branch)}`;
  const indexUrl = `${rawBase}/${indexEntry.path.split('/').map(encodeURIComponent).join('/')}`;
  totalBytes += await downloadFile(indexUrl, path.join(outDir, 'index.html'));
  fileCount += 1;

  const indexHtml = fs.readFileSync(path.join(outDir, 'index.html'), 'utf-8');
  if (prefix && /\.\.\/(\.\.\/)?shared\//.test(indexHtml)) {
    sharedEntries = tree.filter(
      (e) =>
        e.type === 'blob' &&
        e.path.startsWith('shared/') &&
        !SKIP_EXT_RE.test(e.path) &&
        (e.size || 0) <= MAX_SINGLE_FILE_BYTES
    );
    // Rewrite ../../shared/ or ../shared/ to ./__shared/
    const rewritten = indexHtml.replace(/(["'(])(?:\.\.\/)+shared\//g, '$1./__shared/');
    fs.writeFileSync(path.join(outDir, 'index.html'), rewritten, 'utf-8');
  }

  const downloadQueue: Array<{ remotePath: string; localPath: string; size: number }> = [];
  for (const entry of candidates) {
    const rel = prefix ? entry.path.slice(prefix.length) : entry.path;
    if (rel === 'index.html') continue;
    downloadQueue.push({
      remotePath: entry.path,
      localPath: path.join(outDir, rel),
      size: entry.size || 0,
    });
  }
  for (const entry of sharedEntries) {
    const rel = entry.path.replace(/^shared\//, '__shared/');
    downloadQueue.push({
      remotePath: entry.path,
      localPath: path.join(outDir, rel),
      size: entry.size || 0,
    });
  }

  const estimatedTotal = downloadQueue.reduce((acc, item) => acc + item.size, totalBytes);
  if (estimatedTotal > MAX_TOTAL_BUNDLE_BYTES) {
    throw new Error(`Bundle exceeds ${Math.round(MAX_TOTAL_BUNDLE_BYTES / 1024 / 1024)}MB limit (${Math.round(estimatedTotal / 1024 / 1024)}MB)`);
  }

  // Parallel download (concurrency 8)
  const concurrency = 8;
  let cursor = 0;
  async function worker() {
    while (cursor < downloadQueue.length) {
      const idx = cursor++;
      const item = downloadQueue[idx];
      const url = `${rawBase}/${item.remotePath.split('/').map(encodeURIComponent).join('/')}`;
      const bytes = await downloadFile(url, item.localPath);
      totalBytes += bytes;
      fileCount += 1;
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, downloadQueue.length) }, () => worker()));

  return { fileCount, totalBytes };
}
