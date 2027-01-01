import fs from 'node:fs';
import path from 'node:path';
import type { GameOrientation } from '../../src/types/game';

export interface ShimInspection {
  isDouyinXiaozhan: boolean;
  orientation: GameOrientation;
  customDetailEntryButton: boolean;
  htmlTitle: string;
}

const SHIM_SOURCE = path.resolve(process.cwd(), 'public/runtime/dy-shim.js');

export function inspectAndInjectShim(gameDir: string, slug: string): ShimInspection {
  const indexPath = path.join(gameDir, 'index.html');
  if (!fs.existsSync(indexPath)) {
    throw new Error(`Missing index.html in ${gameDir}`);
  }

  let html = fs.readFileSync(indexPath, 'utf-8');

  // Read openplay.json if present
  let openplay: Record<string, unknown> | null = null;
  const openplayPath = path.join(gameDir, 'openplay.json');
  if (fs.existsSync(openplayPath)) {
    try {
      openplay = JSON.parse(fs.readFileSync(openplayPath, 'utf-8'));
    } catch {
      openplay = null;
    }
  }

  const hasSdkFile = fs.existsSync(path.join(gameDir, 'douyin-interact-bridge-sdk.js'));
  const referencesDy =
    /\bdouyin-interact-bridge-sdk\.js\b/.test(html) ||
    /\bwindow\.dy\b|\bdy\.(onLifecycleChange|watchSafeArea|deferFeedReady|enterDetail|loadArchive)\b/.test(html);

  const isDouyinXiaozhan = Boolean(openplay || hasSdkFile || referencesDy);

  // Detect orientation
  let orientation: GameOrientation = 'portrait';
  const metaMatch = html.match(/<meta[^>]+name=["']openplay-orientation["'][^>]+content=["'](portrait|landscape)["']/i);
  if (metaMatch) {
    orientation = metaMatch[1].toLowerCase() === 'landscape' ? 'landscape' : 'portrait';
  } else if (openplay) {
    const devOri = String(openplay.deviceOrientation || openplay.feedOrientation || '').toLowerCase();
    if (devOri === 'landscape') orientation = 'landscape';
  } else if (/landscape/i.test(html) && !/portrait/i.test(html)) {
    orientation = 'landscape';
  }

  const customDetailEntryButton =
    openplay && typeof openplay.customDetailEntryButton === 'boolean'
      ? openplay.customDetailEntryButton
      : true;

  // Extract HTML <title>
  const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const htmlTitle = titleMatch ? titleMatch[1].replace(/\s+/g, ' ').trim() : '';

  // Copy self-contained dy-shim.js into the game bundle
  if (fs.existsSync(SHIM_SOURCE)) {
    fs.copyFileSync(SHIM_SOURCE, path.join(gameDir, '__dougame_shim.js'));
  }

  // Inject config + shim as the very first script in <head>
  if (!html.includes('__dougame_shim.js')) {
    const snippet = `<script>window.__DOUGAME_CONFIG__=${JSON.stringify({ slug })};</script><script src="./__dougame_shim.js"></script>`;
    if (/<head[^>]*>/i.test(html)) {
      html = html.replace(/<head[^>]*>/i, (match) => `${match}\n${snippet}`);
    } else if (/<html[^>]*>/i.test(html)) {
      html = html.replace(/<html[^>]*>/i, (match) => `${match}\n<head>${snippet}</head>`);
    } else {
      html = `${snippet}\n${html}`;
    }
    fs.writeFileSync(indexPath, html, 'utf-8');
  }

  return {
    isDouyinXiaozhan,
    orientation,
    customDetailEntryButton,
    htmlTitle,
  };
}
