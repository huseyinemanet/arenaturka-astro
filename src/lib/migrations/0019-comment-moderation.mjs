// Additive sidecars preserve the public status contract for image rollback.
export function up(db){
 db.exec(`
 CREATE TABLE comment_moderation(comment_id INTEGER PRIMARY KEY, state TEXT NOT NULL, version INTEGER NOT NULL DEFAULT 1, reasons TEXT NOT NULL DEFAULT '[]');
 CREATE TABLE comment_audit(id INTEGER PRIMARY KEY AUTOINCREMENT,comment_id INTEGER NOT NULL,actor TEXT NOT NULL,operation TEXT NOT NULL,before_state TEXT NOT NULL,after_state TEXT NOT NULL,note TEXT NOT NULL DEFAULT '',created_at INTEGER NOT NULL);
 CREATE INDEX comment_audit_comment ON comment_audit(comment_id,id);
 CREATE TABLE comment_reports(id INTEGER PRIMARY KEY AUTOINCREMENT,comment_id INTEGER NOT NULL,member_id INTEGER NOT NULL,reason TEXT NOT NULL,created_at INTEGER NOT NULL,resolved_at INTEGER,UNIQUE(comment_id,member_id));
 CREATE INDEX comment_reports_open ON comment_reports(resolved_at,comment_id);
 `);
 for(const [table,key] of [['comments','NEW.id'],['guest_comments','-NEW.id']]){
  db.exec(`CREATE TRIGGER moderation_${table}_insert AFTER INSERT ON ${table} BEGIN
   INSERT INTO comment_moderation(comment_id,state) VALUES(${key},NEW.status) ON CONFLICT(comment_id) DO UPDATE SET state=excluded.state,version=version+1,reasons='[]'; END;
   CREATE TRIGGER moderation_${table}_update AFTER UPDATE OF status,content ON ${table} BEGIN
   INSERT INTO comment_moderation(comment_id,state) VALUES(${key},NEW.status) ON CONFLICT(comment_id) DO UPDATE SET state=excluded.state,version=version+1; END;
   CREATE TRIGGER moderation_${table}_delete AFTER DELETE ON ${table} BEGIN
   INSERT INTO comment_moderation(comment_id,state) VALUES(${table==='comments'?'OLD.id':'-OLD.id'},'deleted') ON CONFLICT(comment_id) DO UPDATE SET state='deleted',version=version+1;
   DELETE FROM comment_reports WHERE comment_id=${table==='comments'?'OLD.id':'-OLD.id'}; END;`);
 }
}
