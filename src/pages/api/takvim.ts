import type { APIRoute } from 'astro';
import { db } from '../../lib/db.mjs';
import { writeDatabase } from '../../lib/db-write.mjs';
import { readMemberSession } from '../../lib/member-auth.mjs';
import { action, personal, ics } from '../../lib/games/follows.mjs';
import { releaseList } from '../../lib/games/calendar.mjs';
import { config } from '../../lib/games/releases.mjs';
const headers = {
  'Cache-Control': 'private, no-store',
  'Referrer-Policy': 'no-referrer',
  'X-Robots-Tag': 'noindex',
};
const error = (status: number) => new Response(null, { status, headers });
export const GET: APIRoute = ({ locals, url }) => {
  if (!config(db).visible) return error(404);
  const token = url.searchParams.get('abonelik'),
    id = Number(url.searchParams.get('ics'));
  if (token || id) {
    const user =
      token && /^[a-f0-9]{64}$/.test(token)
        ? db
            .prepare(
              'SELECT p.* FROM game_release_reminders p JOIN members m ON p.member_id=m.id WHERE p.token=? AND m.source_active=1',
            )
            .get(token)
        : null;
    if ((token && !user) || (!token && !Number.isSafeInteger(id))) return error(404);
    const rows = db
      .prepare(
        `SELECT r.*,g.name title FROM game_releases r JOIN games g ON g.id=r.game_id WHERE r.hidden=0 AND length(period)=10 AND ${user ? "r.game_id IN (SELECT game_id FROM game_follows WHERE member_id=?) AND (?='' OR platform=?)" : 'r.id=?'}`,
      )
      .all(...(user ? [user.member_id, user.platform, user.platform] : [id]));
    if (!user && !rows.length) return error(404);
    // Keep the feed's original revisions and cancellation records.
    const releases = new Map<number, { title: string; href: string; genres: string[]; tr: string[]; free: boolean }>();
    for (const release of releaseList(db,
      user ? "AND r.game_id IN (SELECT game_id FROM game_follows WHERE member_id=?) AND (?='' OR r.platform=?) AND length(r.period)=10" : 'AND r.id=?',
      user ? [user.member_id, user.platform, user.platform] : [id],
    )) releases.set(release.id, release);
    for (const row of rows) {
      const release = releases.get(row.id);
      if (!release) continue;
      const { title, href, genres, tr, free } = release;
      Object.assign(row, { title, href, genres, tr, free });
    }
    return new Response(ics(rows), {
      headers: {
        ...headers,
        'Content-Type': 'text/calendar; charset=utf-8',
        'Content-Disposition': 'attachment; filename="arena.ics"',
      },
    });
  }
  const m = locals.member;
  const info = personal(db, m?.member_id);
  return Response.json({ csrf: m?.csrf, ids: info?.ids, votes: info?.votes }, { headers });
};
export const POST: APIRoute = async ({ request, cookies }) => {
  if (
    !config(db).visible ||
    request.headers.get('content-type') !== 'application/json' ||
    Number(request.headers.get('content-length')) > 8192
  )
    return error(400);
  const reader = request.body?.getReader();
  if (!reader) return error(400);
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > 8192) {
      await reader.cancel();
      return error(413);
    }
    chunks.push(value);
  }
  let data;
  try {
    data = JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    return error(400);
  }
  if (!data?.op) return error(400);
  return writeDatabase(
    () => {
      const m = readMemberSession(cookies.get('arena_member')?.value, undefined, { upgrade: false });
      if (!m || !data.csrf || m.csrf !== data.csrf) return error(403);
      return action(db, m.member_id, data) ? Response.json({ ok: true }, { headers }) : error(400);
    },
    { signal: request.signal },
  );
};
