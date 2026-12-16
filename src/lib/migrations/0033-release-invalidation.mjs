export function up(db){
 for(const table of ['game_releases','game_release_sync','game_follows','game_expectations']){
 for(const action of ['insert','update','delete']){
 const when=table==='game_release_sync'&&action==='update'?'WHEN OLD.visible IS NOT NEW.visible':'';
 db.exec(`CREATE TRIGGER dirty_${table}_${action} AFTER ${action} ON ${table} ${when} BEGIN
 UPDATE html_invalidation SET generation=generation+1,pending_since=CASE WHEN generation=acknowledged THEN unixepoch() ELSE pending_since END,
 changed_at=unixepoch(),last_source='games',last_operation='${action}' WHERE id=1; END;`);
 }
 }
}
