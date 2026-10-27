// Additive; previous readers keep using the existing posts/pages contracts.
export function up(db){
 db.exec(`
 CREATE TABLE discovery_modified(post_id INTEGER PRIMARY KEY REFERENCES posts(id) ON DELETE CASCADE,modified_at INTEGER NOT NULL);
 INSERT INTO discovery_modified SELECT id,MAX(created_at,updated_at) FROM posts;
 CREATE TRIGGER discovery_post_insert AFTER INSERT ON posts BEGIN INSERT INTO discovery_modified VALUES(NEW.id,MAX(NEW.created_at,NEW.updated_at)); END;
 CREATE TABLE indexnow_outbox(path TEXT PRIMARY KEY,generation INTEGER NOT NULL DEFAULT 1,attempts INTEGER NOT NULL DEFAULT 0,next_at INTEGER NOT NULL DEFAULT 0,status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','done','failed')),code TEXT NOT NULL DEFAULT '',updated_at INTEGER NOT NULL);
 CREATE INDEX indexnow_due ON indexnow_outbox(status,next_at);
 CREATE TABLE indexnow_worker(id INTEGER PRIMARY KEY CHECK(id=1),owner TEXT NOT NULL DEFAULT '',lease_until INTEGER NOT NULL DEFAULT 0,next_at INTEGER NOT NULL DEFAULT 0,dropped INTEGER NOT NULL DEFAULT 0);
 INSERT INTO indexnow_worker(id) VALUES(1);
 CREATE TRIGGER discovery_post_modified AFTER UPDATE OF title,content,excerpt,cover,author_id,category_id ON posts
 WHEN OLD.title IS NOT NEW.title OR OLD.content IS NOT NEW.content OR OLD.excerpt IS NOT NEW.excerpt OR OLD.cover IS NOT NEW.cover OR OLD.author_id IS NOT NEW.author_id OR OLD.category_id IS NOT NEW.category_id
 BEGIN INSERT INTO discovery_modified VALUES(NEW.id,MAX(NEW.created_at,NEW.updated_at,unixepoch())) ON CONFLICT(post_id) DO UPDATE SET modified_at=MAX(modified_at,excluded.modified_at); END;
 `);
 const enabled="COALESCE((SELECT value FROM settings WHERE key='indexnow_enabled'),'0')='1'";
 const enqueue=(slug,condition="1")=>`INSERT INTO indexnow_outbox(path,updated_at) SELECT '/'||${slug},unixepoch() WHERE (${condition}) AND (EXISTS(SELECT 1 FROM indexnow_outbox WHERE path='/'||${slug}) OR (SELECT COUNT(*) FROM indexnow_outbox)<10000) ON CONFLICT(path) DO UPDATE SET generation=generation+1,attempts=0,next_at=0,status='pending',code='',updated_at=excluded.updated_at; UPDATE indexnow_worker SET dropped=dropped+1 WHERE (${condition}) AND NOT EXISTS(SELECT 1 FROM indexnow_outbox WHERE path='/'||${slug});`;
 for(const table of ['posts','pages']){
  db.exec(`CREATE TRIGGER indexnow_${table}_insert AFTER INSERT ON ${table} WHEN ${enabled} AND NEW.status='published' BEGIN ${enqueue('NEW.slug')} END;
  CREATE TRIGGER indexnow_${table}_delete AFTER DELETE ON ${table} WHEN ${enabled} AND OLD.status='published' BEGIN ${enqueue('OLD.slug')} END;
  CREATE TRIGGER indexnow_${table}_update AFTER UPDATE ON ${table} WHEN ${enabled} AND (OLD.status='published' OR NEW.status='published') AND (OLD.slug IS NOT NEW.slug OR OLD.status IS NOT NEW.status OR OLD.title IS NOT NEW.title OR OLD.content IS NOT NEW.content${table==='posts'?' OR OLD.excerpt IS NOT NEW.excerpt OR OLD.cover IS NOT NEW.cover':''}) BEGIN ${enqueue('OLD.slug',"OLD.status='published' AND (OLD.slug IS NOT NEW.slug OR NEW.status<>'published')")} ${enqueue('NEW.slug',"NEW.status='published'")} END;`);
 }
}
