// Missing epochs (including previous-image writes) deliberately mean a full scan.
export function up(db) {
  db.exec(`CREATE TABLE game_catalog_additions(epoch INTEGER PRIMARY KEY, names TEXT NOT NULL);
    CREATE TABLE game_projection_revision_work(domain TEXT PRIMARY KEY, revision INTEGER NOT NULL);
    INSERT INTO game_projection_revision_work VALUES ('identity',0),('recommendations',0),('aliases',0);`);
  for (const event of ['INSERT','UPDATE','DELETE']) {
    const sides = event === 'UPDATE' ? ['OLD','NEW'] : [event === 'DELETE' ? 'OLD' : 'NEW'];
    function watch(domain, table, columns, predicate = '') {
      const guards = [];
      if (event === 'UPDATE') guards.push(columns.split(' ').map(c => `OLD.${c} IS NOT NEW.${c}`).join(' OR '));
      if (predicate) guards.push(predicate);
      db.exec(`CREATE TRIGGER projection_${domain}_${table}_${event} AFTER ${event} ON ${table}
        ${guards.length ? 'WHEN (' + guards.join(') AND (') + ')' : ''}
        BEGIN UPDATE ${domain==='calendar'?'game_projection_revision':'game_projection_revision_work'} SET revision=revision+1 WHERE domain='${domain}'; END;`);
    }
    watch('aliases','game_aliases','game_id normalized');
    watch('aliases','games','id name igdb_id metadata');
    watch('identity','games','id name igdb_id metadata url cover_id');
    watch('identity','settings','key value',sides.map(s=>`${s}.key GLOB 'game_profile:*'`).join(' OR '));
    watch('recommendations','game_releases','game_id platform period state kind hidden');
    const data = s => `CASE WHEN json_valid(${s}.value) THEN ${s}.value ELSE '{}' END`;
    const price = s => `json_extract(${data(s)},'$.free','$.at')`;
    const priceChange = event==='UPDATE' ? `OLD.key IS NOT NEW.key OR ${price('OLD')} IS NOT ${price('NEW')}` : '1';
    watch('recommendations','settings','key value',sides.map(s=>`
      ${s}.key='game_translation_enabled' OR ${s}.key GLOB 'game_tr:*' OR ${s}.key GLOB 'game_time_to_beat:*'
      OR (${s}.key GLOB 'game_price:*' AND (${priceChange}) AND json_extract(${data(s)},'$.free') IS NOT NULL)`).join(' OR '));
    if (event==='UPDATE') {
      db.exec('DROP TRIGGER projection_calendar_post_games_UPDATE');
      watch('calendar','post_games','game_id');
    }
  }
}
