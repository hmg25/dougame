import fs from 'node:fs';
import path from 'node:path';
import type { CategoryInfo, GameCategoryId, GameEntry } from '../types/game';
import categoriesData from '../../data/categories.json';

export const CATEGORIES: CategoryInfo[] = categoriesData as CategoryInfo[];

export const CATEGORY_MAP: Record<GameCategoryId, CategoryInfo> = Object.fromEntries(
  CATEGORIES.map((c) => [c.id, c])
) as Record<GameCategoryId, CategoryInfo>;

const GAMES_DIR = path.resolve(process.cwd(), 'data/games');

export function loadAllGames(): GameEntry[] {
  if (!fs.existsSync(GAMES_DIR)) return [];
  const files = fs
    .readdirSync(GAMES_DIR)
    .filter((file) => file.endsWith('.json') && !file.startsWith('_'))
    .sort();

  const games: GameEntry[] = [];
  for (const file of files) {
    try {
      const raw = fs.readFileSync(path.join(GAMES_DIR, file), 'utf-8');
      const parsed = JSON.parse(raw) as GameEntry;
      if (parsed && parsed.slug && parsed.title && parsed.playUrl) {
        games.push(parsed);
      }
    } catch (err) {
      console.error(`[catalog] Failed to parse ${file}:`, err);
    }
  }

  return games.sort((a, b) => {
    const featA = a.featured ? 1 : 0;
    const featB = b.featured ? 1 : 0;
    if (featA !== featB) return featB - featA;
    if (a.featured && b.featured) {
      const orderA = a.featuredOrder ?? 999;
      const orderB = b.featuredOrder ?? 999;
      if (orderA !== orderB) return orderA - orderB;
    }
    return (b.addedAt || '').localeCompare(a.addedAt || '');
  });
}

export function getFeaturedGames(games: GameEntry[], limit = 6): GameEntry[] {
  const explicitlyFeatured = games
    .filter((g) => g.featured)
    .sort((a, b) => (a.featuredOrder ?? 999) - (b.featuredOrder ?? 999));

  if (explicitlyFeatured.length >= limit) {
    return explicitlyFeatured.slice(0, limit);
  }
  const seen = new Set(explicitlyFeatured.map((g) => g.slug));
  const rest = games.filter((g) => !seen.has(g.slug));
  return [...explicitlyFeatured, ...rest].slice(0, limit);
}

export function getRelatedGames(games: GameEntry[], current: GameEntry, limit = 6): GameEntry[] {
  return games
    .filter((g) => g.slug !== current.slug)
    .sort((a, b) => {
      const sameCatA = a.category === current.category ? 1 : 0;
      const sameCatB = b.category === current.category ? 1 : 0;
      if (sameCatA !== sameCatB) return sameCatB - sameCatA;
      const sameOriA = a.orientation === current.orientation ? 1 : 0;
      const sameOriB = b.orientation === current.orientation ? 1 : 0;
      if (sameOriA !== sameOriB) return sameOriB - sameOriA;
      return (b.stars || 0) - (a.stars || 0);
    })
    .slice(0, limit);
}

export function getCategoryCounts(games: GameEntry[]): Record<string, number> {
  const counts: Record<string, number> = { all: games.length };
  for (const cat of CATEGORIES) {
    counts[cat.id] = 0;
  }
  for (const g of games) {
    counts[g.category] = (counts[g.category] || 0) + 1;
  }
  return counts;
}
