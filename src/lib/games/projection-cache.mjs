// Public data only. Revisions are maintained by SQL triggers for every writer,
// including the previous image. Never publish an uncommitted projection.
const caches = new WeakMap();
export function publicProjection(db, domain, key, load) {
  const nested = db.isTransaction;
  let domains = caches.get(db);
  if (!domains) caches.set(db, domains = new Map());
  const revisionQuery = domain === 'identity'
    ? 'SELECT revision FROM game_projection_revision_work WHERE domain=?'
    : 'SELECT revision FROM game_projection_revision WHERE domain=?';
  const revision = db.prepare(revisionQuery).get(domain).revision;
  let state = domains.get(domain);
  if (nested) {
    if (state?.revision === revision && state.entries.has(key)) return state.entries.get(key);
    return load();
  }
  if (!state || state.revision !== revision) {
    // Catalog rows also reference the old profile metadata. Release both
    // references before reading the next full generation.
    if (domain === 'identity' && state) domains.delete('catalog');
    domains.set(domain, state = { revision, entries: new Map() });
  }
  if (state.entries.has(key)) return state.entries.get(key);
  db.exec('BEGIN');
  try {
    const snapshot = db.prepare(revisionQuery).get(domain).revision;
    const value = load();
    db.exec('COMMIT');
    // A writer may have committed between the first revision read and BEGIN.
    if (snapshot !== state.revision) {
      domains.set(domain, state = { revision: snapshot, entries: new Map() });
    }
    const size = item => Array.isArray(item) ? item.length : item instanceof Map ? item.size :
      (item?.releases?.length ?? item?.games?.length ?? 1);
    const rows = size(value);
    // Oversized feeds must not evict every useful window or stay resident.
    // Keep the shared ID-to-slug index available across nested snapshots.
    if(rows>100000 && domain!=='slugs')return value;
    // Limit both key count and retained rows (many broad filtered feeds must
    // not multiply the whole catalog's memory use).
    while (state.entries.size && (state.entries.size >= 32 ||
      [...state.entries.values()].reduce((n,item) => n + size(item),0) + rows > 100000)) {
      state.entries.delete(state.entries.keys().next().value);
    }
    state.entries.set(key, value);
    return value;
  } catch (error) {
    if (db.isTransaction) db.exec('ROLLBACK');
    throw error;
  }
}
