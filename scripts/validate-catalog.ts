import fs from 'node:fs';
import path from 'node:path';
import type { GameEntry } from '../src/types/game';

const CATEGORIES_PATH = path.resolve(process.cwd(), 'data/categories.json');
const GAMES_DIR = path.resolve(process.cwd(), 'data/games');

const categories = JSON.parse(fs.readFileSync(CATEGORIES_PATH, 'utf-8')) as Array<{ id: string }>;
const validCategories = new Set(categories.map((c) => c.id));

let errors = 0;
const slugs = new Set<string>();

if (!fs.existsSync(GAMES_DIR)) {
  console.log('No data/games directory yet (0 games).');
  process.exit(0);
}

const files = fs.readdirSync(GAMES_DIR).filter((f) => f.endsWith('.json'));
for (const file of files) {
  const full = path.join(GAMES_DIR, file);
  let game: GameEntry;
  try {
    game = JSON.parse(fs.readFileSync(full, 'utf-8')) as GameEntry;
  } catch (err) {
    console.error(`[ERROR] ${file}: Invalid JSON (${err})`);
    errors++;
    continue;
  }

  const expectedSlug = file.replace(/\.json$/, '');
  if (game.slug !== expectedSlug) {
    console.error(`[ERROR] ${file}: slug "${game.slug}" does not match filename "${expectedSlug}"`);
    errors++;
  }
  if (slugs.has(game.slug)) {
    console.error(`[ERROR] ${file}: duplicate slug "${game.slug}"`);
    errors++;
  }
  slugs.add(game.slug);

  if (!game.title?.trim()) {
    console.error(`[ERROR] ${file}: missing title`);
    errors++;
  }
  if (!validCategories.has(game.category)) {
    console.error(`[ERROR] ${file}: invalid category "${game.category}"`);
    errors++;
  }
  if (!['portrait', 'landscape'].includes(game.orientation)) {
    console.error(`[ERROR] ${file}: invalid orientation "${game.orientation}"`);
    errors++;
  }
  if (!/^https?:\/\//.test(game.playUrl || '')) {
    console.error(`[ERROR] ${file}: playUrl must be an absolute HTTP(S) URL`);
    errors++;
  }
  if (!/^https?:\/\//.test(game.coverUrl || '')) {
    console.error(`[ERROR] ${file}: coverUrl must be an absolute HTTP(S) URL`);
    errors++;
  }
  if (!game.author || !game.sourceUrl) {
    console.error(`[ERROR] ${file}: missing author or sourceUrl attribution`);
    errors++;
  }
}

if (errors > 0) {
  console.error(`\nCatalog validation failed with ${errors} error(s).`);
  process.exit(1);
}

console.log(`Catalog valid: ${files.length} game(s) verified.`);
