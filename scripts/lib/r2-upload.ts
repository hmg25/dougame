import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { PutObjectCommand, S3Client } from '@aws-sdk/client-s3';

const CONTENT_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.htm': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.ogg': 'audio/ogg',
  '.m4a': 'audio/mp4',
  '.wasm': 'application/wasm',
  '.glb': 'model/gltf-binary',
  '.gltf': 'model/gltf+json',
  '.bin': 'application/octet-stream',
};

function getContentType(filePath: string): string {
  const ext = path.extname(filePath).toLowerCase();
  return CONTENT_TYPES[ext] || 'application/octet-stream';
}

function listFilesRecursive(dir: string): string[] {
  const results: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...listFilesRecursive(full));
    } else if (entry.isFile()) {
      results.push(full);
    }
  }
  return results;
}

function getS3Client(): S3Client | null {
  const accountId = process.env.CLOUDFLARE_ACCOUNT_ID?.trim();
  const accessKeyId = process.env.R2_ACCESS_KEY_ID?.trim();
  const secretAccessKey = process.env.R2_SECRET_ACCESS_KEY?.trim();
  if (!accountId || !accessKeyId || !secretAccessKey) return null;

  return new S3Client({
    region: 'auto',
    endpoint: `https://${accountId}.r2.cloudflarestorage.com`,
    credentials: { accessKeyId, secretAccessKey },
  });
}

export async function uploadGameBundleToR2(opts: {
  slug: string;
  gameDir: string;
  coverPath: string;
  dryRun?: boolean;
}): Promise<{ playUrl: string; coverUrl: string; uploadedCount: number }> {
  const { slug, gameDir, coverPath, dryRun = false } = opts;
  const bucket = process.env.R2_BUCKET_NAME?.trim() || 'dougame-assets';
  const publicBase = (process.env.R2_PUBLIC_BASE_URL?.trim() || 'https://assets.dougame.fun').replace(/\/$/, '');

  const files = listFilesRecursive(gameDir);
  const uploadItems: Array<{ key: string; filePath: string; contentType: string; cacheControl: string }> = files.map(
    (filePath) => {
      const rel = path.relative(gameDir, filePath).split(path.sep).join('/');
      const isHtml = rel.endsWith('.html');
      return {
        key: `games/${slug}/${rel}`,
        filePath,
        contentType: getContentType(filePath),
        cacheControl: isHtml ? 'public, max-age=300' : 'public, max-age=86400',
      };
    }
  );

  if (fs.existsSync(coverPath)) {
    uploadItems.push({
      key: `covers/${slug}.jpg`,
      filePath: coverPath,
      contentType: 'image/jpeg',
      cacheControl: 'public, max-age=86400',
    });
  }

  if (dryRun) {
    return {
      playUrl: `${publicBase}/games/${slug}/index.html`,
      coverUrl: `${publicBase}/covers/${slug}.jpg`,
      uploadedCount: uploadItems.length,
    };
  }

  const s3 = getS3Client();
  if (s3) {
    const concurrency = 10;
    let cursor = 0;
    async function worker() {
      while (cursor < uploadItems.length) {
        const item = uploadItems[cursor++];
        const body = fs.readFileSync(item.filePath);
        await s3.send(
          new PutObjectCommand({
            Bucket: bucket,
            Key: item.key,
            Body: body,
            ContentType: item.contentType,
            CacheControl: item.cacheControl,
          })
        );
      }
    }
    await Promise.all(Array.from({ length: Math.min(concurrency, uploadItems.length) }, () => worker()));
  } else {
    // Fallback to wrangler r2 object put --remote (uses local wrangler login / CLOUDFLARE_API_TOKEN)
    for (const item of uploadItems) {
      execFileSync(
        'npx',
        [
          'wrangler',
          'r2',
          'object',
          'put',
          `${bucket}/${item.key}`,
          '--file',
          item.filePath,
          '--content-type',
          item.contentType,
          '--cache-control',
          item.cacheControl,
          '--remote',
        ],
        { stdio: 'pipe' }
      );
    }
  }

  return {
    playUrl: `${publicBase}/games/${slug}/index.html`,
    coverUrl: `${publicBase}/covers/${slug}.jpg`,
    uploadedCount: uploadItems.length,
  };
}
