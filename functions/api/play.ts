interface Env {
  DB?: D1Database;
}

const SLUG_RE = /^[a-z0-9][a-z0-9-_]{0,96}$/;

export const onRequestPost: PagesFunction<Env> = async ({ env, request }) => {
  if (!env.DB) {
    return new Response(JSON.stringify({ ok: true, plays: 1, likes: 0 }), {
      headers: { 'content-type': 'application/json; charset=utf-8' },
    });
  }

  try {
    const body = (await request.json().catch(() => ({}))) as { slug?: string };
    const slug = String(body.slug || '').trim().toLowerCase();
    if (!SLUG_RE.test(slug)) {
      return new Response(JSON.stringify({ ok: false, error: 'Invalid slug' }), {
        status: 400,
        headers: { 'content-type': 'application/json; charset=utf-8' },
      });
    }

    await env.DB.prepare(
      `INSERT INTO game_stats (slug, plays, likes, updated_at)
       VALUES (?, 1, 0, datetime('now'))
       ON CONFLICT(slug) DO UPDATE SET
         plays = plays + 1,
         updated_at = datetime('now')`
    )
      .bind(slug)
      .run();

    const row = await env.DB.prepare('SELECT plays, likes FROM game_stats WHERE slug = ?')
      .bind(slug)
      .first<{ plays: number; likes: number }>();

    return new Response(
      JSON.stringify({
        ok: true,
        slug,
        plays: Number(row?.plays) || 1,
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
