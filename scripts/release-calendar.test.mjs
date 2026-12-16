import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import {
  applyBatch,
  decodeRelease,
  day,
  shift,
  today,
  validPeriod,
  record,
  config,
  nextReleaseBatch,
} from '../src/lib/games/releases.mjs';
import { notices, deliverNotice } from '../src/lib/games/notices.mjs';
import { editRelease } from '../src/lib/games/release-admin.mjs';
import { action, personal, ics, google } from '../src/lib/games/follows.mjs';
const dir = mkdtempSync(join(tmpdir(), 'at-release-cal-'));
process.env.DATA_DIR = dir;
const { db } = await import('../src/lib/db.mjs');
const { calendar } = await import('../src/lib/games/calendar.mjs');
const { GET, POST } = await import('../src/pages/api/takvim.ts');
after(() => {
  db.close();
  rmSync(dir, { force: true, recursive: true });
});
const now = Date.now(),
  p = shift(today(), 7);
const one = (sql, ...params) => db.prepare(sql).get(...params);
const x = {
  id: 100,
  date: Date.parse(p) / 1000,
  platform: { name: 'PlayStation 5' },
  release_region: { region: 'worldwide' },
  date_format: { format: 'YYYYMMDD' },
  status: { name: 'Full Release' },
};
const row = {
  id: 72,
  name: 'Example',
  url: 'https://www.igdb.com/games/example',
  game_type: { type: 'Main Game' },
  first_release_date: x.date,
  release_dates: [x, { ...x, id: 101, platform: { name: 'PC (Microsoft Windows)' } }],
};
const sync = () => applyBatch(db, { ids: [72] }, [row], now);
const first = () => one("SELECT * FROM game_releases WHERE source='igdb:100'");
test('precision, region, invalid day and Turkey midnight', () => {
  assert.equal(config(db).visible, 0);
  assert.equal(today(Date.parse('2026-12-31T21:00Z')), '2027-01-01');
  assert.equal(validPeriod('2027-02-29'), false);
  assert.equal(validPeriod('2028-02-29'), true);
  for (const [format, expected] of Object.entries({
    YYYYMMDD: p,
    YYYYMM: p.slice(0, 7),
    YYYY: p.slice(0, 4),
    YYYYQ2: p.slice(0, 4) + '-Q2',
    TBD: '',
    unknown: '',
  }))
    assert.equal(decodeRelease({ ...x, date_format: { format } }).period, expected);
  assert.equal(decodeRelease({ ...x, release_region: { region: 'japan' } }), null);
});
test('disabled imports, idempotency, platform grouping and personal selection', () => {
  sync();
  assert.equal(first(), undefined);
  db.exec(
    "UPDATE game_release_sync SET enabled=1,visible=1,mail=1; INSERT INTO members(id,login,display_name,email,registered_at,source_active) VALUES(1,'test','Test','test@example.invalid',1,1),(2,'other','Other','',1,1)",
  );
  assert.equal(nextReleaseBatch(db, now).cursor, 0);
  sync();
  sync();
  assert.equal(one('SELECT count(*) n FROM game_release_history').n, 2);
  const url = new URL('https://arenaturka.com/?donem=soon');
  assert.deepEqual(calendar(db, url).sorted[0].ports, ['PS5', 'PC']);
  url.searchParams.set('platform', 'PC');
  assert.deepEqual(calendar(db, url).sorted[0].ports, ['PC']);
  assert.equal(calendar(db, url, '', 2).sorted.length, 0);
  assert.equal(calendar(db, url, '2027/foo'), null);
});
test('Archive search combines a game name with the active period and platform selection', () => {
  const url = new URL('https://arenaturka.com/oyun-cikis-takvimi?donem=soon&q=EXAM&platform=PC');
  assert.deepEqual(calendar(db, url).sorted[0].ports, ['PC']);
  url.searchParams.set('platform', 'PC|PS5');
  assert.deepEqual(calendar(db, url).sorted[0].ports, ['PS5', 'PC']);
  url.searchParams.set('platform', '');
  assert.equal(calendar(db, url).sorted.length, 1);
  url.searchParams.set('q', 'other');
  assert.equal(calendar(db, url).sorted.length, 0);
});
test('merge, vote updates, subscription revocation, unauthorized writes', async () => {
  const game = first().game_id;
  action(db, 1, { op: 'merge', ids: [game, game] });
  assert.deepEqual(personal(db, 1).ids, [game]);
  for (const score of [3, 5]) assert(action(db, 1, { op: 'vote', game, score }));
  assert.equal(personal(db, 1).votes[game], 5);
  action(db, 1, { op: 'token' });
  const token = personal(db, 1).prefs.token;
  const read = () => GET({ url: new URL('https://arenaturka.com/api/takvim?abonelik=' + token) });
  const feed = await (await read()).text();
  assert.match(feed, /BEGIN:VEVENT/);
  assert.match(feed, /DTEND;VALUE=DATE:/);
  action(db, 1, { op: 'revoke' });
  assert.equal((await read()).status, 404);
  assert.equal(
    (
      await POST({
        request: new Request('https://arenaturka.com/api/takvim', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: '{"op":"token"}',
        }),
        cookies: { get() {} },
      })
    ).status,
    403,
  );
  assert(!ics([{ period: '2027' }]).includes('VEVENT'));
});
test('one notification per release, revision and reminder; mail opt-out', async () => {
  action(db, 1, { op: 'prefs', week: true, day: true, email: true, platform: 'PS5' });
  notices(db, now);
  notices(db, now);
  assert.equal(one('SELECT count(*) n FROM game_notifications').n, 1);
  let sent = 0;
  await deliverNotice(db, async () => sent++, undefined, now);
  assert.equal(sent, 1);
  notices(db, now + 6 * day);
  assert.equal(one('SELECT count(*) n FROM game_notifications').n, 2);
  action(db, 1, { op: 'prefs', day: true });
  await deliverNotice(db, async () => sent++, undefined, now + 6 * day);
  assert.equal(sent, 1);
});
test('locked dates, editor conflict and cancellation', () => {
  const old = first();
  record(db, old.game_id, { ...old, locked: true }, 'editor', now, old);
  x.date += 86400;
  sync();
  sync();
  const locked = first();
  assert.equal(locked.period, p);
  assert(locked.pending);
  const form = new FormData();
  form.set('id', String(old.id));
  form.set('op', 'accept');
  form.set('revision', '1');
  assert.equal(editRelease(db, form, 'editor'), 409);
  form.set('revision', String(locked.revision));
  assert.equal(editRelease(db, form, 'editor'), 200);
  assert.equal(first().period, shift(p, 1));
  const next = first();
  record(db, next.game_id, { ...next, state: 'canceled' }, 'editor', now, next);
  assert.match(ics([{ ...first(), title: 'X' }]), /STATUS:CANCELLED/);
  assert.equal(calendar(db, new URL('https://arenaturka.com/?donem=soon&platform=PS5')).sorted.length, 0);
});

test('Calendar exports share localized details, profile link and an exclusive all-day end date', () => {
  const row = {
    id: 17, title: 'Yıldız, Dünya', period: '2026-12-31', updated: '2026-12-01T12:00:00Z',
    revision: 3, platform: 'PC', href: '/oyun/yildiz', genres: ['Macera'], kind: 'early',
    tr: ['Subtitles'], free: true,
  };
  const params = new URL(google(row)).searchParams;
  assert.equal(params.get('dates'), '20261231/20270101');
  assert.match(params.get('text'), /Erken erişim/);
  const file = ics([row]);
  for (const line of file.split('\r\n')) assert(Buffer.byteLength(line) <= 75);
  const unfolded = file.replaceAll('\r\n ', '');
  for (const text of ['31 Aralık 2026', 'PC', 'Macera', 'Türkçe altyazı', 'https://arenaturka.com/oyun/yildiz']) {
    assert(params.get('details').includes(text));
    assert(unfolded.includes(text));
  }
  assert(unfolded.includes('DTEND;VALUE=DATE:20270101'));
  assert(unfolded.includes('SUMMARY:Yıldız\\, Dünya'));
});
