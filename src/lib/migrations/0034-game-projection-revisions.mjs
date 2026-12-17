// Additive, built-in SQL triggers: old-image and worker writes remain visible.
export function up(db) {
  db.exec(`CREATE TABLE game_projection_revision(domain TEXT PRIMARY KEY,revision INTEGER NOT NULL);
    INSERT INTO game_projection_revision VALUES('slugs',0),('catalog',0),('calendar',0);`);
  const dependencies = [
    ['slugs','games',['id','igdb_id','name']],
    ['catalog','games',['id','igdb_id','name','url','cover_id','metadata']],
    ['catalog','posts',['id','status','created_at']],
    ['catalog','content_versions',['kind','entity_id','version']],
    ['catalog','game_match_state',['post_id','mode','generation','status']],
    ['catalog','post_games',null],
    ['catalog','settings',['key','value'],"$.key GLOB 'game_profile:*'"],
    ['calendar','games',['id','igdb_id','name','cover_id','metadata']],
    ['calendar','game_releases',['id','game_id','platform','period','kind','state','pinned','region','hidden']],
    ['calendar','game_follows',null],
    ['calendar','game_expectations',null],
    ['calendar','post_games',null],
    ['calendar','settings',['key','value'],"$.key GLOB 'game_profile:*' OR $.key GLOB 'game_price:*'"],
  ];
  for (const [domain,table,fields,filter] of dependencies) {
    const columns = fields || db.prepare(`PRAGMA table_info(${table})`).all().map(r => r.name);
    for (const event of ['INSERT','UPDATE','DELETE']) {
      const conditions = [];
      if (event === 'UPDATE') conditions.push(columns.map(f => `OLD."${f}" IS NOT NEW."${f}"`).join(' OR '));
      if (filter) conditions.push((event === 'UPDATE' ? ['OLD','NEW'] : [event === 'DELETE' ? 'OLD' : 'NEW'])
        .map(side => '(' + filter.replaceAll('$',side) + ')').join(' OR '));
      db.exec(`CREATE TRIGGER projection_${domain}_${table}_${event} AFTER ${event} ON ${table}
        ${conditions.length ? 'WHEN (' + conditions.join(') AND (') + ')' : ''}
        BEGIN UPDATE game_projection_revision SET revision=revision+1 WHERE domain='${domain}'; END;`);
    }
  }
}
