import { config, record, validPeriod, kinds, states } from './releases.mjs';
export function editRelease(db, form, actor, now = Date.now()) {
  const value = (k) => String(form.get(k) || '').trim();
  const op = value('op'),
    id = Number(value('id')),
    version = Number(value('revision'));
  if (['settings', 'sync'].includes(op)) {
    if (config(db).revision !== version) return 409;
    if (op === 'sync') {
      db.prepare("UPDATE game_release_sync SET next_at=0,error='',revision=revision+1").run();
    } else
      db.prepare('UPDATE game_release_sync SET visible=?,enabled=?,mail=?,revision=revision+1').run(
        +form.has('visible'),
        +form.has('enabled'),
        +form.has('mail'),
      );
    db.prepare('INSERT INTO release_audit(actor,action,created) VALUES(?,?,?)').run(actor, op, now);
    return 200;
  }
  const old = id ? db.prepare('SELECT * FROM game_releases WHERE id=?').get(id) : null;
  if (id && (!old || old.revision !== version)) return 409;
  if (op === 'accept' || op === 'keep') {
    if (!old?.pending || old.pending.startsWith('ignored:')) return 409;
    if (op === 'keep') {
      db.prepare("UPDATE game_releases SET pending='ignored:'||pending,revision=revision+1 WHERE id=?").run(id);
      db.prepare('INSERT INTO release_audit(actor,action,created) VALUES(?,?,?)').run(actor, 'keep:' + id, now);
      return 200;
    }
    const r = { ...old, ...JSON.parse(old.pending) };
    record(db, old.game_id, r, actor, now, old);
    return 200;
  }
  const game = old?.game_id || Number(value('game'));
  const r = {
    source: old?.source,
    platform: value('platform'),
    region: value('region'),
    period: value('period'),
    kind: value('kind'),
    state: value('state'),
    link: value('link'),
    note: value('note'),
    pinned: form.has('pinned'),
    locked: form.has('locked'),
    hidden: form.has('hidden'),
  };
  if (
    op !== 'save' ||
    !Number.isSafeInteger(game) ||
    !db.prepare('SELECT 1 FROM games WHERE id=?').get(game) ||
    !validPeriod(r.period) ||
    !r.platform ||
    r.platform.length > 80 ||
    !['turkey', 'worldwide', 'europe'].includes(r.region) ||
    !Object.hasOwn(kinds, r.kind) ||
    !Object.hasOwn(states, r.state) ||
    r.note.length > 1000 ||
    r.link.length > 1024 ||
    !URL.canParse(r.link) ||
    new URL(r.link).protocol !== 'https:' ||
    (r.state === 'released' && r.period.length !== 10)
  )
    return 400;
  if (
    db
      .prepare(
        'SELECT 1 FROM game_releases WHERE game_id=? AND platform=? AND period=? AND region=? AND kind=? AND id<>?',
      )
      .get(game, r.platform, r.period, r.region, r.kind, id)
  )
    return 409;
  record(db, game, r, actor, now, old);
  return 200;
}
