// Additive and SQL-only: older application/worker writers also invalidate.
export function up(db){
 db.exec(`CREATE TABLE html_invalidation(
 id INTEGER PRIMARY KEY CHECK(id=1),epoch TEXT NOT NULL CHECK(length(epoch)=32),
 generation INTEGER NOT NULL DEFAULT 0 CHECK(typeof(generation)='integer' AND generation BETWEEN 0 AND 9007199254740991),
 acknowledged INTEGER NOT NULL DEFAULT 0 CHECK(acknowledged BETWEEN 0 AND generation),
 changed_at INTEGER NOT NULL DEFAULT 0,pending_since INTEGER NOT NULL DEFAULT 0,
 last_source TEXT NOT NULL DEFAULT '',last_operation TEXT NOT NULL DEFAULT '',
 attempts INTEGER NOT NULL DEFAULT 0,failures INTEGER NOT NULL DEFAULT 0,
 last_attempt_at INTEGER NOT NULL DEFAULT 0,last_error TEXT NOT NULL DEFAULT '' CHECK(last_error IN ('','busy','timeout','unavailable','rejected')));
 INSERT INTO html_invalidation(id,epoch) VALUES(1,lower(hex(randomblob(16))));
 CREATE TRIGGER html_invalidation_keep_row BEFORE DELETE ON html_invalidation BEGIN SELECT RAISE(ABORT,'Invalidation state cannot be deleted'); END;`);
 // Broad invalidation is deliberate. Never record row IDs, URLs, old/new values,
 // sessions or actor data. Session/queue/telemetry writes are not dependencies.
 const tables=['posts','pages','post_slug_history','page_slug_history','categories','category_order','tags','post_tags','source_hashtag_relations',
  'comments','guest_comments','media','media_albums','media_album_items','members','member_login_history','member_groups','member_avatars','member_avatar_presets',
  'content_versions','game_match_state','settings','polls','poll_options','poll_votes','games','post_games','discovery_modified'];
 for(const table of tables){
  // Captured from the frozen v25 schema at migration time. Future columns need
  // an explicit migration extending these dependencies; no request-time DDL.
  const columns=db.prepare(`PRAGMA table_info(${table})`).all().map(row=>row.name);
  if(!columns.length)throw new Error('Missing invalidation dependency: '+table);
  const watched=table==='game_match_state'?['post_id','mode','generation','status']:columns;
  const different=watched.map(column=>`OLD."${column}" IS NOT NEW."${column}"`).join(' OR ');
  for(const operation of ['INSERT','UPDATE','DELETE'])db.exec(`CREATE TRIGGER html_dirty_${table}_${operation.toLowerCase()} AFTER ${operation} ON ${table}${operation==='UPDATE'?' WHEN '+different:''} BEGIN
   UPDATE html_invalidation SET generation=generation+1,
    pending_since=CASE WHEN generation=acknowledged THEN unixepoch() ELSE pending_since END,
    changed_at=unixepoch(),last_source='${table}',last_operation='${operation.toLowerCase()}' WHERE id=1;
  END;`);
 }
}
