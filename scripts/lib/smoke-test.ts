import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { chromium, type Browser } from 'playwright';
import type { GameOrientation } from '../../src/types/game';

const MIME_MAP: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.htm': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.cjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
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
  '.txt': 'text/plain; charset=utf-8',
};

export interface SmokeTestResult {
  ok: boolean;
  coverPath?: string;
  errors: string[];
  warnings: string[];
  hasCanvasOrContent: boolean;
}

function startStaticServer(rootDir: string): Promise<{ server: http.Server; url: string }> {
  return new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      const reqUrl = new URL(req.url || '/', 'http://127.0.0.1');
      let relPath = decodeURIComponent(reqUrl.pathname).replace(/^\/+/, '');
      if (!relPath || relPath.endsWith('/')) relPath += 'index.html';

      const absPath = path.resolve(rootDir, relPath);
      if (!absPath.startsWith(path.resolve(rootDir))) {
        res.writeHead(403);
        res.end('Forbidden');
        return;
      }

      if (!fs.existsSync(absPath) || fs.statSync(absPath).isDirectory()) {
        res.writeHead(404);
        res.end('Not Found');
        return;
      }

      const ext = path.extname(absPath).toLowerCase();
      res.writeHead(200, {
        'content-type': MIME_MAP[ext] || 'application/octet-stream',
        'cache-control': 'no-store',
      });
      fs.createReadStream(absPath).pipe(res);
    });

    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      if (!addr || typeof addr === 'string') return reject(new Error('Failed to bind server'));
      resolve({ server, url: `http://127.0.0.1:${addr.port}/index.html` });
    });
  });
}

let sharedBrowser: Browser | null = null;

export async function getBrowser(): Promise<Browser> {
  if (sharedBrowser && sharedBrowser.isConnected()) return sharedBrowser;
  try {
    sharedBrowser = await chromium.launch({ headless: true });
    return sharedBrowser;
  } catch {
    // Fallback to installed Chrome on macOS/Linux if Playwright Chromium isn't installed
    sharedBrowser = await chromium.launch({ headless: true, channel: 'chrome' });
    return sharedBrowser;
  }
}

export async function closeSharedBrowser(): Promise<void> {
  if (sharedBrowser) {
    await sharedBrowser.close().catch(() => {});
    sharedBrowser = null;
  }
}

export async function smokeTestAndCapture(opts: {
  gameDir: string;
  slug: string;
  orientation: GameOrientation;
  coverOutPath: string;
}): Promise<SmokeTestResult> {
  const { gameDir, slug, orientation, coverOutPath } = opts;
  const errors: string[] = [];
  const warnings: string[] = [];

  const { server, url } = await startStaticServer(gameDir);

  try {
    const browser = await getBrowser();
    const viewport =
      orientation === 'landscape'
        ? { width: 960, height: 540 }
        : { width: 420, height: 640 };

    const context = await browser.newContext({
      viewport,
      deviceScaleFactor: 2,
      hasTouch: true,
      isMobile: orientation === 'portrait',
    });

    const page = await context.newPage();

    page.on('pageerror', (err) => {
      errors.push(`PageError: ${err.message}`);
    });
    page.on('console', (msg) => {
      if (msg.type() === 'error') {
        const txt = msg.text();
        // Ignore harmless external font/analytics/audio autoplay warnings
        if (/favicon\.ico|AudioContext|play\(\) failed|net::ERR_FAILED/i.test(txt)) {
          warnings.push(txt);
        } else {
          warnings.push(`ConsoleError: ${txt}`);
        }
      }
    });
    page.on('response', (res) => {
      if (res.status() >= 400 && res.url().startsWith('http://127.0.0.1')) {
        const pathname = new URL(res.url()).pathname;
        if (!/favicon\.ico/i.test(pathname)) {
          warnings.push(`404 local asset: ${pathname}`);
        }
      }
    });

    await page.goto(`${url}?game=${encodeURIComponent(slug)}`, {
      waitUntil: 'domcontentloaded',
      timeout: 20000,
    });

    // Wait for rendering & animations to settle
    await page.waitForTimeout(2400);

    // Check DOM/Canvas presence and non-empty visual state
    const metrics = await page.evaluate(() => {
      const canvases = Array.from(document.querySelectorAll('canvas'));
      const activeCanvas = canvases.some((c) => {
        const rect = c.getBoundingClientRect();
        return rect.width >= 100 && rect.height >= 100;
      });
      const visibleText = (document.body?.innerText || '').trim().length;
      const childCount = document.body ? document.body.querySelectorAll('*').length : 0;

      // Sample canvas pixel diversity if readable
      let canvasNonUniform = false;
      for (const c of canvases) {
        try {
          const ctx = c.getContext('2d');
          if (!ctx || c.width < 10 || c.height < 10) continue;
          const stepX = Math.max(1, Math.floor(c.width / 12));
          const stepY = Math.max(1, Math.floor(c.height / 12));
          const samples = new Set<string>();
          for (let y = stepY; y < c.height; y += stepY) {
            for (let x = stepX; x < c.width; x += stepX) {
              const p = ctx.getImageData(x, y, 1, 1).data;
              samples.add(`${p[0] >> 4},${p[1] >> 4},${p[2] >> 4}`);
            }
          }
          if (samples.size >= 3) {
            canvasNonUniform = true;
            break;
          }
        } catch {
          // WebGL canvas or tainted canvas - treat active large canvas as valid
          canvasNonUniform = true;
        }
      }

      return { activeCanvas, visibleText, childCount, canvasNonUniform };
    });

    const hasCanvasOrContent =
      metrics.activeCanvas || metrics.visibleText > 5 || metrics.childCount >= 5;

    if (!hasCanvasOrContent) {
      errors.push('Blank page: no visible canvas or rendered DOM elements');
    }

    // Take cover screenshot
    fs.mkdirSync(path.dirname(coverOutPath), { recursive: true });
    await page.screenshot({
      path: coverOutPath,
      type: 'jpeg',
      quality: 86,
      timeout: 12000,
    });

    // Verify screenshot file isn't suspiciously tiny (solid black/white JPEG < 4KB)
    const shotSize = fs.statSync(coverOutPath).size;
    if (shotSize < 3200 && !metrics.canvasNonUniform) {
      errors.push(`Screenshot looks blank/solid (${shotSize} bytes)`);
    }

    await context.close();

    return {
      ok: errors.length === 0,
      coverPath: coverOutPath,
      errors,
      warnings,
      hasCanvasOrContent,
    };
  } catch (err) {
    return {
      ok: false,
      errors: [...errors, `SmokeTest exception: ${err instanceof Error ? err.message : String(err)}`],
      warnings,
      hasCanvasOrContent: false,
    };
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}
