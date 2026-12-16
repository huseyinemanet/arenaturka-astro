import { putGame, isCatalogGameExcluded } from './repository.mjs';
import { classify } from './bulk-import.mjs';
export const root = '/oyun-cikis-takvimi',
  day = 86400000;
export const months = 'ocak subat mart nisan mayis haziran temmuz agustos eylul ekim kasim aralik'.split(' ');
export const platforms = {
  pc: 'PC',
  ps5: 'PS5',
  ps4: 'PS4',
  xbox: 'Xbox Series X|S',
  'xbox-one': 'Xbox One',
  switch: 'Nintendo Switch',
  'nintendo-switch-2': 'Nintendo Switch 2',
  mac: 'macOS',
  ios: 'iOS',
  android: 'Android',
};
export const langs = { Interface: 'Türkçe arayüz', Subtitles: 'Türkçe altyazı', Audio: 'Türkçe seslendirme' };
export const kinds = {
  main: 'Tam sürüm',
  early: 'Erken erişim',
  dlc: 'DLC',
  expansion: 'Genişleme paketi',
  remake: 'Remake',
  remaster: 'Remaster',
  port: 'Yeni platform',
};
export const states = {
  planned: 'Planlandı',
  released: 'Yayınlandı',
  delayed: 'Ertelendi',
  canceled: 'İptal edildi',
};
export const iso = (time) => new Date(time).toISOString().slice(0, 10);
export const today = (now = Date.now()) => iso(now + 10800000);
export const shift = (date, n) => iso(Date.parse(date) + n * day);
export function validPeriod(p) {
  if (p === '') return true;
  if (!/^(19|20)\d\d(-Q[1-4]|-(0[1-9]|1[012])(-[0-3]\d)?)?$/.test(p)) return false;
  return (
    Number.isFinite(Date.parse(p.slice(0, 4))) &&
    (p.length !== 10 || (Number.isFinite(Date.parse(p)) && iso(Date.parse(p)) === p))
  );
}
export function label(p) {
  if (!p) return 'Tarih açıklanmadı';
  if (p.includes('Q')) return p.slice(0, 4) + ' · ' + p.at(-1) + '. çeyrek';
  if (p.length === 4) return p;
  return new Date(p).toLocaleDateString('tr-TR', {
    year: 'numeric',
    month: 'long',
    ...(p.length === 10 ? { day: 'numeric', weekday: 'long' } : {}),
    timeZone: 'UTC',
  });
}
export const hasRelease = (db, id) =>
  !!id &&
  !!config(db).visible &&
  !!db.prepare('SELECT 1 FROM game_releases WHERE game_id=? AND hidden=0 LIMIT 1').get(id);
export const config = (db) => db.prepare('SELECT * FROM game_release_sync WHERE id=1').get();
export function decodeRelease(x, type, first) {
  const platform =
    { 'PC (Microsoft Windows)': 'PC', 'PlayStation 5': 'PS5', 'PlayStation 4': 'PS4', Mac: 'macOS' }[
      x.platform?.name
    ] || x.platform?.name;
  const region = x.release_region?.region,
    status = x.status?.name,
    format = x.date_format?.format;
  if (
    !Number.isSafeInteger(x.id) ||
    !platform ||
    !['worldwide', 'europe', 'turkey'].includes(region) ||
    (status && !['Full Release', 'Early Access'].includes(status))
  )
    return null;
  const date = x.date > 0 && x.date < 4102444800 ? iso(x.date * 1000) : '';
  let period = '';
  if (date && format === 'YYYYMMDD') period = date;
  else if (date && format === 'YYYYMM') period = date.slice(0, 7);
  else if (date && format === 'YYYY') period = date.slice(0, 4);
  else if (date && /^YYYYQ[1-4]$/.test(format)) period = date.slice(0, 4) + '-' + format.slice(4);
  const kind =
    status === 'Early Access'
      ? 'early'
      : { 'DLC / Addon': 'dlc', Expansion: 'expansion', Remake: 'remake', Remaster: 'remaster', Port: 'port' }[
          type
        ] || (first && x.date - first > 2 * 86400 ? 'port' : 'main');
  return { source: 'igdb:' + x.id, platform, region, period, kind, state: 'planned' };
}
export function record(db, gameId, r, actor, now, old = null) {
  const values = [
    r.platform,
    r.region,
    r.period,
    r.kind,
    r.state,
    r.link || '',
    r.note || '',
    +!!r.hidden,
    +!!r.pinned,
    +!!r.locked,
    now,
  ];
  let id = old?.id;
  if (old)
    db.prepare(
      "UPDATE game_releases SET platform=?,region=?,period=?,kind=?,state=?,link=?,note=?,hidden=?,pinned=?,locked=?,updated=?,revision=revision+1,pending='' WHERE id=?",
    ).run(...values, id);
  else
    id = db
      .prepare(
        'INSERT INTO game_releases(platform,region,period,kind,state,link,note,hidden,pinned,locked,updated,game_id,source) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)',
      )
      .run(...values, gameId, r.source || null).lastInsertRowid;
  const current = db.prepare('SELECT * FROM game_releases WHERE id=?').get(id);
  const event = !old
    ? 'Yeni kayıt'
    : old.state !== r.state
      ? states[r.state]
      : old.period === r.period
        ? 'Düzenleme'
        : old.period.length !== 10 || r.period.length !== 10
          ? 'Tarih değişti'
          : old.period < r.period
            ? 'Tarih ileri alındı'
            : 'Tarih öne çekildi';
  db.prepare(
    'INSERT INTO game_release_history(release_id,before_data,after_data,actor,event,created) VALUES(?,?,?,?,?,?)',
  ).run(id, JSON.stringify(old), JSON.stringify(current), actor, event, now);
  return current;
}
export function nextReleaseBatch(db, now) {
  const c = config(db);
  if (!c.enabled) return null;
  if (c.next_at <= now) return { cursor: c.cursor };
  const ids = db
    .prepare(
      'SELECT igdb_id FROM game_release_jobs j JOIN games g ON g.id=j.game_id WHERE due<=? ORDER BY due LIMIT 20',
    )
    .all(now)
    .map((r) => r.igdb_id);
  return ids.length ? { ids } : null;
}
export function applyBatch(db, batch, rows, now) {
  const c = config(db);
  if (!c.enabled || rows?.tokenReady || (!batch.ids && batch.cursor !== c.cursor)) return;
  if (!Array.isArray(rows) || rows.some((row) => !Number.isSafeInteger(row?.id)))
    throw Error('invalid-release-response');
  const schedule = db.prepare(
    'UPDATE game_release_jobs SET due=? WHERE game_id=(SELECT id FROM games WHERE igdb_id=?)',
  );
  for (const id of batch.ids || []) schedule.run(now + day, id);
  for (const row of rows) {
    const eligible = classify(row, now, true);
    if (row.game_status?.status === 'Rumored' || !eligible || eligible.review || isCatalogGameExcluded(db, row.id))
      continue;
    const releases = (row.release_dates || [])
      .map((x) => decodeRelease(x, row.game_type?.type, row.first_release_date))
      .filter(Boolean);
    const existing = db.prepare('SELECT id FROM games WHERE igdb_id=?').get(row.id);
    if (!existing && !releases.length) continue;
    const game = existing?.id || putGame(db, eligible.game, now);
    let delay = 168;
    for (const r of releases) {
      const delta = (Date.parse(r.period) - Date.parse(today(now))) / day;
      if (r.period.length === 10 && delta >= -1)
        delay = Math.min(delay, delta <= 1 ? 6 : delta <= 7 ? 12 : delta <= 30 ? 24 : delta <= 90 ? 72 : 168);
      let old = db.prepare('SELECT * FROM game_releases WHERE source=?').get(r.source);
      // Link a pre-existing manual edition instead of publishing a second, conflicting date.
      if (!old) {
        const manual = db
          .prepare(
            'SELECT * FROM game_releases WHERE game_id=? AND source IS NULL AND platform=? AND region=? AND kind=? ORDER BY locked DESC,id LIMIT 1',
          )
          .get(game, r.platform, r.region, r.kind);
        if (manual) {
          db.prepare('UPDATE game_releases SET source=?,revision=revision+1 WHERE id=?').run(r.source, manual.id);
          old = { ...manual, source: r.source, revision: manual.revision + 1 };
        }
      }
      if (row.game_status?.status === 'Cancelled') r.state = 'canceled';
      else if (old?.state === 'released' || old?.state === 'delayed' || old?.state === 'canceled')
        r.state = old.state;
      else if (
        r.period.length === 10 &&
        r.period <= today(now) &&
        row.first_release_date === Date.parse(r.period) / 1000 &&
        (r.kind === 'early' ? row.game_status?.status === 'Early Access' : row.game_status?.status === 'Released')
      )
        r.state = 'released';
      if (old && old.game_id !== game) continue;
      if (old && ['period', 'platform', 'region', 'kind', 'state'].every((k) => old[k] === r[k])) {
        if (old.pending)
          db.prepare("UPDATE game_releases SET pending='',revision=revision+1 WHERE id=?").run(old.id);
        continue;
      }
      if (
        old?.locked ||
        (old && old.period && !r.period) ||
        (old && old.state === 'released' && old.period !== r.period)
      ) {
        const pending = JSON.stringify(r);
        if (old.pending !== pending && old.pending !== 'ignored:' + pending)
          db.prepare('UPDATE game_releases SET pending=?,revision=revision+1 WHERE id=?').run(pending, old.id);
        continue;
      }
      record(
        db,
        game,
        { ...old, ...r, link: row.url, hidden: old?.hidden ?? r.region === 'europe' },
        'IGDB',
        now,
        old,
      );
    }
    schedule.run(now + delay * 3600000, row.id);
  }
  if (!batch.ids)
    db.prepare('UPDATE game_release_sync SET cursor=?,next_at=?').run(
      rows.length === 20 ? rows.at(-1).id : 0,
      rows.length === 20 ? now + 5000 : now + day,
    );
  db.prepare("UPDATE game_release_sync SET last_ok=?,error=''").run(now);
}
