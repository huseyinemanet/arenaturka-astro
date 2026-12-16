import { randomBytes } from 'node:crypto';
import { langs, platforms, shift, today, kinds, label, root } from './releases.mjs';
export const events = {
  change: 'Tarih duyuruları ve değişiklikler',
  week: '7 gün önce',
  day: '1 gün önce',
  launch: 'Yayınlandığında',
};
export function personal(db, id) {
  if (!id) return null;
  const prefs = db.prepare('SELECT * FROM game_release_reminders WHERE member_id=?').get(id);
  return {
    prefs: prefs || { events: Object.keys(events).join(','), platform: '', email: 0, token: '' },
    ids: db
      .prepare('SELECT game_id FROM game_follows WHERE member_id=?')
      .all(id)
      .map((x) => x.game_id),
    votes: Object.fromEntries(
      db
        .prepare('SELECT game_id,score FROM game_expectations WHERE member_id=?')
        .all(id)
        .map((x) => [x.game_id, x.score]),
    ),
  };
}
export function action(db, id, data) {
  if (data.op === 'follow' && data.on !== undefined && typeof data.on !== 'boolean') return false;
  const game = Number(data.game),
    now = Date.now();
  const valid = (n) => Number.isSafeInteger(n) && n > 0 && db.prepare('SELECT 1 FROM games WHERE id=?').get(n);
  if (data.op === 'follow' || data.op === 'merge') {
    const ids = data.op === 'merge' ? data.ids : [game];
    if (!Array.isArray(ids) || ids.length > 100 || (data.op === 'follow' && !valid(game))) return false;
    for (const n of ids)
      if (valid(n)) {
        if (data.op === 'follow' && data.on === false) {
          db.prepare('DELETE FROM game_follows WHERE member_id=? AND game_id=?').run(id, n);
          db.prepare(
            'UPDATE game_notifications SET mail_at=0 WHERE member_id=? AND release_id IN (SELECT id FROM game_releases WHERE game_id=?)',
          ).run(id, n);
        } else db.prepare('INSERT OR IGNORE INTO game_follows VALUES(?,?,?)').run(id, n, now);
      }
  } else if (
    data.op === 'vote' &&
    valid(game) &&
    Number.isInteger(data.score) &&
    data.score >= 1 &&
    data.score <= 5 &&
    db
      .prepare(
        "SELECT 1 FROM game_releases WHERE game_id=? AND hidden=0 AND state IN ('planned','delayed') AND (period='' OR period>=substr(?,1,length(period)))",
      )
      .get(game, today())
  ) {
    db.prepare(
      'INSERT INTO game_expectations VALUES(?,?,?) ON CONFLICT(member_id,game_id) DO UPDATE SET score=excluded.score',
    ).run(id, game, data.score);
  } else if (data.op === 'seen') db.prepare('UPDATE game_notifications SET seen=1 WHERE member_id=?').run(id);
  else if (['prefs', 'token', 'revoke'].includes(data.op)) {
    db.prepare('INSERT OR IGNORE INTO game_release_reminders(member_id) VALUES(?)').run(id);
    if (data.op === 'prefs') {
      const selected = Object.keys(events)
        .filter((k) => data[k])
        .join(',');
      db.prepare('UPDATE game_release_reminders SET events=?,email=?,platform=? WHERE member_id=?').run(
        selected,
        +!!data.email,
        Object.values(platforms).includes(data.platform) ? data.platform : '',
        id,
      );
      db.prepare('UPDATE game_notifications SET mail_at=0 WHERE member_id=? AND (?=0 OR instr(?,event)=0)').run(
        id,
        +!!data.email,
        selected,
      );
    } else
      db.prepare('UPDATE game_release_reminders SET token=? WHERE member_id=?').run(
        data.op === 'token' ? randomBytes(32).toString('hex') : null,
        id,
      );
  } else return false;
  return true;
}
const compact = (s) => s.replaceAll('-', '');
const escape = (s) =>
  s
    .replaceAll('\\', '\\\\')
    .replace(/\r\n?|\n/g, '\\n')
    .replace(/[,;]/g, '\\$&');
function fold(line) {
  let out = '',
    length = 0;
  for (const char of line) {
    const size = Buffer.byteLength(char);
    if (length + size > 75) {
      out += '\r\n ';
      length = 1;
    }
    out += char;
    length += size;
  }
  return out;
}
function reminder(r) {
  const platforms = r.ports?.length ? r.ports.join(', ') : r.platform;
  const url = 'https://arenaturka.com' + (r.href || root + '?tarih=' + r.period);
  const support = r.tr?.map(key => langs[key]).filter(Boolean);
  const details = [
    r.title + ' · ' + (kinds[r.kind] || 'Oyun çıkışı'),
    'Çıkış tarihi: ' + label(r.period),
    'Platform: ' + platforms,
    r.genres?.length && 'Tür: ' + r.genres.join(', '),
    support?.length && support.join(' · '),
    r.free && 'Ücretsiz oynanabilir',
    '',
    'Güncel bilgiler ve tarih değişiklikleri için ArenaTurka:',
    url,
  ].filter(line => typeof line === 'string').join('\n');
  return { title: r.title + ' · ' + (kinds[r.kind] || 'Çıkış') + ' (' + platforms + ')', details, url };
}

export function ics(rows) {
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//ArenaTurka//Oyun Takvimi//TR', 'CALSCALE:GREGORIAN'];
  for (const r of rows)
    if (r.period.length === 10) {
      const event = reminder(r);
      lines.push(
        'BEGIN:VEVENT',
        'UID:release-' + r.id + '@arenaturka.com',
        'SEQUENCE:' + r.revision,
        'DTSTAMP:' + new Date(r.updated).toISOString().replace(/[-:]/g, '').slice(0, 15) + 'Z',
        'DTSTART;VALUE=DATE:' + compact(r.period),
        'DTEND;VALUE=DATE:' + compact(shift(r.period, 1)),
        'SUMMARY:' + escape(event.title),
        'DESCRIPTION:' + escape(event.details),
        'URL:' + event.url,
        'TRANSP:TRANSPARENT',
        'STATUS:' + (r.state === 'canceled' ? 'CANCELLED' : 'CONFIRMED'),
        'END:VEVENT',
      );
    }
  return [...lines, 'END:VCALENDAR', ''].map(fold).join('\r\n');
}
export function google(r) {
  const event = reminder(r);
  return (
    'https://calendar.google.com/calendar/render?' +
    new URLSearchParams({
      action: 'TEMPLATE',
      text: event.title,
      details: event.details,
      dates: compact(r.period) + '/' + compact(shift(r.period, 1)),
    })
  );
}
