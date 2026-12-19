import { genres, modes } from './taxonomy.mjs';

// Only the two filter menus need vocabulary from outside the displayed
// interval. Return distinct combinations, not entire game/release records.
export function calendarOptions(db) {
  const options = [new Set(), new Set()];
  const rows = db
    .prepare(
      `SELECT DISTINCT
    coalesce(json_extract(p.value,'$.metadata.genres'),json_extract(g.metadata,'$.genres')) genres,
    coalesce(json_extract(p.value,'$.metadata.gameModes'),json_extract(g.metadata,'$.gameModes')) modes
    FROM games g LEFT JOIN settings p ON p.key='game_profile:'||g.id
    WHERE EXISTS (SELECT 1 FROM game_releases r WHERE r.game_id=g.id AND r.hidden=0 AND r.state<>'canceled')`,
    )
    .iterate();
  for (const row of rows) {
    for (const v of JSON.parse(row.genres || '[]')) options[0].add(genres[v] || v);
    for (const v of JSON.parse(row.modes || '[]')) options[1].add(modes[v] || v);
  }
  return options.map((set) =>
    [...set].sort((a, b) => a.localeCompare(b, 'tr')).map((value) => [value, value]),
  );
}

// Match the full calendar's period/pinned/name/id order and collapse ports
// before choosing sidebar rows. Only hydrate the winning IDs.
export function sidebarIds(db, now) {
  // A plain (unpinned, uncovered) release cannot be in the first four
  // beyond the first four distinct upcoming days. Restrict expensive joins
  // to those days and games with a reason to rank above the date order.
  const rows = db
    .prepare(
      `WITH days AS MATERIALIZED (
      SELECT DISTINCT period FROM game_releases WHERE period>? AND length(period)=10
        AND hidden=0 AND state<>'canceled' AND kind NOT IN ('dlc','expansion')
      ORDER BY period LIMIT 4
    ), followers AS (SELECT game_id, count(*) n FROM game_follows GROUP BY game_id),
      articles AS (SELECT game_id, count(*) n FROM post_games GROUP BY game_id)
    SELECT r.id,r.game_id,r.period,r.kind,r.state,r.pinned,coalesce(f.n,0) followers,coalesce(a.n,0) articles
    FROM game_releases r
    LEFT JOIN followers f ON f.game_id=r.game_id LEFT JOIN articles a ON a.game_id=r.game_id
    CROSS JOIN games g ON g.id=r.game_id
    WHERE r.period>=? AND r.hidden=0 AND r.state<>'canceled' AND r.kind NOT IN ('dlc','expansion')
      AND (f.n>0 OR (r.period>? AND length(r.period)=10 AND (r.pinned>0 OR a.n>0 OR r.period IN days)))
    ORDER BY r.period,r.pinned DESC,g.name,r.id`,
    )
    .iterate(now, now, now);
  const popular = new Map(),
    featured = [];
  let period,
    seen = new Set();
  for (const row of rows) {
    if (period !== row.period) {
      period = row.period;
      seen.clear();
    }
    const key = row.game_id + '/' + row.kind + '/' + row.state;
    if (seen.has(key)) continue;
    seen.add(key);
    if (row.followers && row.state !== 'released') popular.set(row.game_id, row);
    if (row.period <= now || row.period.length !== 10) continue;
    const pos = featured.findIndex(
      (r) => r.pinned < row.pinned || (r.pinned === row.pinned && r.articles < row.articles),
    );
    if (pos >= 0) featured.splice(pos, 0, row);
    else if (featured.length < 4) featured.push(row);
    if (featured.length > 4) featured.pop();
  }
  return [[...popular.values()].sort((a, b) => b.followers - a.followers).slice(0, 5), featured].map((rows) =>
    rows.map((row) => row.id),
  );
}
