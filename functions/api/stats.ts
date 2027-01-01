interface Env {
  DB?: D1Database;
}

const JSON_HEADERS = {
  'content-type': 'application/json; charset=utf-8',
  'cache-control': 'public, max-age=15, s-maxage=30',
};

export const onRequestGet: PagesFunction<Env> = async ({ env, request }) => {
  if (!env.DB) {
    return new Response(JSON.stringify({ ok: true, stats: {} }), { headers: JSON_HEADERS });
  }

  try {
    const url = new URL(request.url);
    const slug = url.searchParams.get('slug');

    if (slug) {
      const row = await env.DB.prepare(
        'SELECT slug, plays, likes FROM game_stats WHERE slug = ?'
      )
        .bind(slug)
        .first<{ slug: string; plays: number; likes: number }>();

      return new Response(
        JSON.stringify({
          ok: true,
          stats: row ? { [row.slug]: { plays: row.plays, likes: row.likes } } : {},
        }),
        { headers: JSON_HEADERS }
      );
    }

    const { results } = await env.DB.prepare(
      'SELECT slug, plays, likes FROM game_stats'
    ).all<{ slug: string; plays: number; likes: number }>();

    const stats: Record<string, { plays: number; likes: number }> = {};
    for (const row of results || []) {
      stats[row.slug] = { plays: Number(row.plays) || 0, likes: Number(row.likes) || 0 };
    }

    return new Response(JSON.stringify({ ok: true, stats }), { headers: JSON_HEADERS });
  } catch (err) {
    return new Response(
      JSON.stringify({ ok: false, stats: {}, error: String(err) }),
      { status: 500, headers: { 'content-type': 'application/json; charset=utf-8' } }
    );
  }
};
