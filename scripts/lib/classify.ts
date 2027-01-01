import type { GameCategoryId } from '../../src/types/game';

export interface ClassificationInput {
  slug: string;
  repoFullName: string;
  subpath?: string;
  htmlTitle?: string;
  repoDescription?: string;
  readmeExcerpt?: string;
}

export interface ClassificationResult {
  title: string;
  summary: string;
  category: GameCategoryId;
  tags: string[];
  rejected?: string;
}

const OPT_OUT_PATTERNS = [
  /禁止转载/i,
  /禁止二改/i,
  /禁止托管/i,
  /禁止任何形式转载/i,
  /all rights reserved/i,
  /do not redistribute/i,
];

const NON_GAME_TEXT_PATTERNS = [
  /\b(crawler|spider|scraper|downloader|live recorder|bot framework)\b/i,
  /(开发\s*skill|玩法策划\s*skill|全流程技能插件|直播录制|无水印视频下载|爬虫实战|弹幕采集器|客服机器人)/i,
];

interface CategoryRule {
  id: GameCategoryId;
  keywords: RegExp[];
  defaultTags: string[];
}

const CATEGORY_RULES: CategoryRule[] = [
  {
    id: 'craft',
    keywords: [
      /(青花|烧瓷|窑|漆扇|掐丝|景泰蓝|点蓝|扎染|拉花|咖啡|拼豆|手艺|非遗|陶瓷|刺绣|剪纸|篆刻|美甲|修复|文物|古玩)/i,
      /(kiln|lacquer|cloisonne|tie-dye|cappuccino|latte|craft|pottery|curio|restore|beads|nail)/i,
    ],
    defaultTags: ['手艺', '治愈'],
  },
  {
    id: 'simulation',
    keywords: [
      /(螺蛳粉|小店|餐厅|蟹堡|汉堡|厨房|摆摊|营业|洗车|赌石|开石|开玉|农场|牧场|澡堂|顾客|收银|经营|沙龙)/i,
      /(shop|diner|salon|kitchen|cafe|car-wash|yidaokaishi|pasture|hoof|customs|post)/i,
    ],
    defaultTags: ['模拟', '经营'],
  },
  {
    id: 'decompress',
    keywords: [
      /(解压|捏捏|软体|果冻|泡泡|按泡泡|高压水枪|冲地毯|洗地毯|倒水|水位|切水果|切割|香槟|开瓶|爽感|asmr|触感|毛球|降温)/i,
      /(squish|jelly|plop|popit|wash|carpet|pour|water-cup|cut|slice|champagne|decompress|fidget|nienie|niebao|cool-off|crack)/i,
    ],
    defaultTags: ['解压', '手感'],
  },
  {
    id: 'puzzle',
    keywords: [
      /(排序|分类|拧螺丝|拆螺丝|解绳|缠绕|拼图|消消乐|合成|数独|连连看|迷宫|逻辑|益智|配对|堆叠|盖楼)/i,
      /(sort|screw|untangle|puzzle|match|stack|tower|candy|merge|maze|2048)/i,
    ],
    defaultTags: ['益智', '闯关'],
  },
  {
    id: 'arcade',
    keywords: [
      /(躲刀|躲避|生存|60秒|拍蚊子|打地鼠|反应|手速|街机|坦克|格斗|跑酷|飞行|御剑|穿云|老板来了|摸鱼|偷懒|吞噬|弹幕|挑战)/i,
      /(survivor|mosquito|slap|boss|bench|tank|fighter|cleaver|swallow|chuan-yun|arcade|reflex|dodge|moyu|toulan)/i,
    ],
    defaultTags: ['街机', '挑战'],
  },
  {
    id: 'creative',
    keywords: [
      /(测试|mbti|测谎|人格|性格|贺卡|圣诞|互动书|实验|脑洞|测一测|心理)/i,
      /(test|mbti|polygraph|persona|card|xmas|interactive|lab)/i,
    ],
    defaultTags: ['创意', '互动'],
  },
];

function cleanTitle(input: ClassificationInput): string {
  const rawHtml = (input.htmlTitle || '').trim();
  const uselessTitles = new Set(['document', 'index', 'game', 'demo', 'vite app', 'h5 game', 'untitled', '']);
  if (rawHtml && !uselessTitles.has(rawHtml.toLowerCase())) {
    return rawHtml.replace(/\s*[|\-–—·]\s*(抖音小站|Douyin|H5|Demo|Game).*$/i, '').trim() || rawHtml;
  }
  const baseName = input.subpath
    ? input.subpath.split('/').pop() || input.slug
    : input.repoFullName.split('/')[1] || input.slug;
  return baseName
    .replace(/^\d+-/, '')
    .replace(/[-_]+/g, ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

function ruleClassify(input: ClassificationInput): ClassificationResult {
  const primaryText = `${input.htmlTitle || ''} ${input.subpath || input.repoFullName}`;
  const secondaryText = input.subpath
    ? `${input.readmeExcerpt || ''}`
    : `${input.repoDescription || ''} ${input.readmeExcerpt || ''}`;
  const combined = `${primaryText} ${secondaryText}`;

  for (const re of OPT_OUT_PATTERNS) {
    if (re.test(combined)) {
      return {
        title: cleanTitle(input),
        summary: '',
        category: 'creative',
        tags: [],
        rejected: 'Source explicitly restricts redistribution',
      };
    }
  }

  for (const re of NON_GAME_TEXT_PATTERNS) {
    if (re.test(input.repoDescription || '') && !input.subpath) {
      return {
        title: cleanTitle(input),
        summary: '',
        category: 'creative',
        tags: [],
        rejected: 'Detected non-game tool/skill repository',
      };
    }
  }

  let bestCategory: GameCategoryId = 'decompress';
  let bestScore = 0;
  let tags: string[] = ['一指可玩', '开源'];

  for (const rule of CATEGORY_RULES) {
    let score = 0;
    for (const kw of rule.keywords) {
      if (kw.test(primaryText)) score += 4;
      else if (kw.test(secondaryText)) score += 1;
    }
    if (score > bestScore) {
      bestScore = score;
      bestCategory = rule.id;
      tags = [...rule.defaultTags, '一指可玩'];
    }
  }

  if (/three\.?js|3d|webgl/i.test(combined)) {
    tags.push('3D');
  }

  const title = cleanTitle(input);
  let summary = '';
  const desc = (input.repoDescription || '').trim();
  if (desc && desc.length >= 6 && desc.length <= 120 && !input.subpath) {
    summary = desc;
  } else if (input.readmeExcerpt) {
    const cleanLine = input.readmeExcerpt
      .split('\n')
      .map((l) => l.replace(/[#>*`\[\]]/g, '').trim())
      .find(
        (l) =>
          l.length >= 10 &&
          !/^http/i.test(l) &&
          !/^npm |^python |^git /i.test(l) &&
          !/^\d{4}-\d{2}-\d{2}/.test(l)
      );
    if (cleanLine) summary = cleanLine.slice(0, 90);
  }
  if (!summary) {
    const catLabels: Record<GameCategoryId, string> = {
      decompress: '轻量解压触感互动小游戏，打开即玩、随时放松一局。',
      craft: '治愈系手艺创作体验小游戏，感受指尖手作的细腻乐趣。',
      puzzle: '轻松上手的益智闯关小游戏，挑战你的观察力与策略。',
      arcade: '快节奏一指反应街机小游戏，一局几十秒随时冲高分。',
      simulation: '趣味模拟经营体验小游戏，在浏览器中开启你的小店日常。',
      creative: '脑洞十足的抖音小站创意互动作品，点开即刻体验。',
    };
    summary = catLabels[bestCategory];
  }

  return {
    title,
    summary,
    category: bestCategory,
    tags: Array.from(new Set(tags)).slice(0, 4),
  };
}

export async function classifyGame(input: ClassificationInput): Promise<ClassificationResult> {
  const base = ruleClassify(input);
  if (base.rejected) return base;

  const apiBase = process.env.LLM_API_BASE?.trim();
  const apiKey = process.env.LLM_API_KEY?.trim();
  const model = process.env.LLM_MODEL?.trim() || 'gpt-4o-mini';

  if (!apiBase || !apiKey) {
    return base;
  }

  try {
    const prompt = [
      '请根据以下开源抖音小站 H5 小游戏信息，输出严格 JSON（无 markdown 包裹）：',
      '{"title":"简短中文游戏名(<=16字)","summary":"一句话吸引人的中文玩法介绍(20-50字)","category":"decompress|craft|puzzle|arcade|simulation|creative","tags":["标签1","标签2","标签3"]}',
      `原始信息: ${JSON.stringify({
        slug: input.slug,
        repo: input.repoFullName,
        subpath: input.subpath,
        htmlTitle: input.htmlTitle,
        repoDescription: input.repoDescription,
        readme: (input.readmeExcerpt || '').slice(0, 500),
      })}`,
    ].join('\n');

    const res = await fetch(`${apiBase.replace(/\/$/, '')}/chat/completions`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model,
        temperature: 0.3,
        messages: [{ role: 'user', content: prompt }],
      }),
    });

    if (!res.ok) return base;
    const json = (await res.json()) as { choices?: Array<{ message?: { content?: string } }> };
    const text = json.choices?.[0]?.message?.content?.trim() || '';
    const match = text.match(/\{[\s\S]*\}/);
    if (!match) return base;
    const parsed = JSON.parse(match[0]) as Partial<ClassificationResult>;
    const validCats = new Set<GameCategoryId>([
      'decompress',
      'craft',
      'puzzle',
      'arcade',
      'simulation',
      'creative',
    ]);
    return {
      title: parsed.title?.trim() || base.title,
      summary: parsed.summary?.trim() || base.summary,
      category: parsed.category && validCats.has(parsed.category) ? parsed.category : base.category,
      tags: Array.isArray(parsed.tags) && parsed.tags.length > 0 ? parsed.tags.slice(0, 4) : base.tags,
    };
  } catch {
    return base;
  }
}
