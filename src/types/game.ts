export type GameCategoryId =
  | 'decompress'
  | 'craft'
  | 'puzzle'
  | 'arcade'
  | 'simulation'
  | 'creative';

export type GameOrientation = 'portrait' | 'landscape';

export interface CategoryInfo {
  id: GameCategoryId;
  name: string;
  shortName: string;
  description: string;
  accent: string;
  bgTint: string;
}

export interface GameEntry {
  slug: string;
  title: string;
  summary: string;
  category: GameCategoryId;
  tags: string[];
  orientation: GameOrientation;
  /** True when the game uses Douyin Xiaozhan dual-scene (Feed + Detail) SDK */
  isDouyinXiaozhan: boolean;
  /** Whether the game provides its own custom detail button in Feed */
  customDetailEntryButton?: boolean;
  /** Public playable entry URL on R2 (e.g. https://assets.dougame.fun/games/<slug>/index.html) */
  playUrl: string;
  /** Cover screenshot URL on R2 or local fallback */
  coverUrl: string;
  /** Original GitHub repository metadata */
  sourceRepo: string;
  sourceUrl: string;
  sourceSubpath?: string;
  sourceCommit?: string;
  author: string;
  authorUrl: string;
  license: string;
  stars: number;
  /** Editorial recommendation controls */
  featured?: boolean;
  featuredOrder?: number;
  featuredNote?: string;
  /** Timestamps (ISO 8601) */
  addedAt: string;
  updatedAt?: string;
  /** Bundle size in KB for transparency */
  bundleSizeKb?: number;
}

export interface GameStats {
  plays: number;
  likes: number;
}

export type GameStatsMap = Record<string, GameStats>;
