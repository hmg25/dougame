interface Env {
  DB?: D1Database;
}

const SLUG_RE = /^[a-z0-9][a-z0-9-_]{0,96}$/;

export const onRequestPost: PagesFunction<Env> = async ({ env, request }) => {
  if (!env.DB) {
    return new Response(JSON.stringify({ ok: true, plays: 0, likes: 1 }), {
      headers: { 'content-type': 'application/json; charset=utf-8' },
    });
  }

  try {
    const body = (await request.json().catch(() => ({}))) as { slug?: string; delta?: number };
    const slug = String(body.slug || '').trim().toLowerCase();
    const delta = body.delta === -1 ? -1 : 1;

    if (!SLUG_RE.test(slug)) {
      return new Response(JSON.stringify({ ok: false, error: 'Invalid slug' }), {
        status: 400,
        headers: { 'content-type': 'application/json; charset=utf-8' },
      });
    }

    if (delta === 1) {
      await env.DB.prepare(
        `INSERT INTO game_stats (slug, plays, likes, updated_at)
         VALUES (?, 0, 1, datetime('now'))
         ON CONFLICT(slug) DO UPDATE SET
           likes = likes + 1,
           updated_at = datetime('now')`
      )
        .bind(slug)
        .run();
    } else {
      await env.DB.prepare(
        `UPDATE game_stats
         SET likes = MAX(0, likes - 1), updated_at = datetime('now')
         WHERE slug = ?`
      )
        .bind(slug)
        .run();
    }

    const row = await env.DB.prepare('SELECT plays, likes FROM game_stats WHERE slug = ?')
      .bind(slug)
      .first<{ plays: number; likes: number }>();

    return new Response(
      JSON.stringify({
        ok: true,
        slug,
        plays: Number(row?.plays) || 0,
        likes: Number(row?.likes) || 0,
      }),
      { headers: { 'content-type': 'application/json; charset=utf-8' } }
    );
  } catch (err) {
    return new Response(JSON.stringify({ ok: false, error: String(err) }), {
      status: 500,
      headers: { 'content-type': 'application/json; charset=utf-8' },
    });
  }
};
