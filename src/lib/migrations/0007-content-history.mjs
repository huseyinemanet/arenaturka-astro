export function up(db){
 db.exec(`
 CREATE TABLE content_versions(kind TEXT NOT NULL CHECK(kind IN ('post','page')),entity_id INTEGER NOT NULL,version INTEGER NOT NULL,deleted INTEGER NOT NULL DEFAULT 0,PRIMARY KEY(kind,entity_id));
 CREATE TABLE content_revisions(kind TEXT NOT NULL,entity_id INTEGER NOT NULL,version INTEGER NOT NULL,change_id TEXT NOT NULL,snapshot TEXT NOT NULL,actor TEXT NOT NULL,operation TEXT NOT NULL,changed_at INTEGER NOT NULL,PRIMARY KEY(kind,entity_id,version),UNIQUE(kind,entity_id,change_id));
 CREATE TABLE content_write_context(id INTEGER PRIMARY KEY CHECK(id=1),kind TEXT NOT NULL,entity_id INTEGER NOT NULL,change_id TEXT NOT NULL,actor TEXT NOT NULL,operation TEXT NOT NULL);
 `);
 db.exec(`
 INSERT INTO content_versions SELECT 'post',id,1,0 FROM posts;
 INSERT INTO content_revisions SELECT 'post',p.id,1,'baseline',json_object('title',p.title,'slug',p.slug,'content',p.content,'excerpt',p.excerpt,'category_id',p.category_id,'author_id',p.author_id,'status',p.status,'cover',p.cover,'created_at',p.created_at,'updated_at',p.updated_at,'tags',json((SELECT coalesce(json_group_array(tag_id),'[]') FROM (SELECT tag_id FROM post_tags WHERE post_id=p.id ORDER BY tag_id)))),'migration','baseline',unixepoch() FROM posts p;
 CREATE TRIGGER posts_revision_insert AFTER INSERT ON posts BEGIN
 INSERT INTO content_versions VALUES('post',NEW.id,1,0) ON CONFLICT(kind,entity_id) DO UPDATE SET version=version+1,deleted=0;
 INSERT INTO content_revisions(kind,entity_id,version,change_id,snapshot,actor,operation,changed_at)
 SELECT 'post',NEW.id,v.version,coalesce((SELECT change_id FROM content_write_context WHERE kind='post' AND (entity_id=NEW.id OR entity_id=0)),lower(hex(randomblob(16)))),json_object('title',NEW.title,'slug',NEW.slug,'content',NEW.content,'excerpt',NEW.excerpt,'category_id',NEW.category_id,'author_id',NEW.author_id,'status',NEW.status,'cover',NEW.cover,'created_at',NEW.created_at,'updated_at',NEW.updated_at,'tags',json((SELECT coalesce(json_group_array(tag_id),'[]') FROM (SELECT tag_id FROM post_tags WHERE post_id=NEW.id ORDER BY tag_id)))),coalesce((SELECT actor FROM content_write_context WHERE kind='post' AND (entity_id=NEW.id OR entity_id=0)),'system'),coalesce((SELECT operation FROM content_write_context WHERE kind='post' AND (entity_id=NEW.id OR entity_id=0)),'create'),unixepoch() FROM content_versions v WHERE v.kind='post' AND v.entity_id=NEW.id
 ON CONFLICT(kind,entity_id,change_id) DO UPDATE SET version=excluded.version,snapshot=excluded.snapshot,changed_at=excluded.changed_at;
 DELETE FROM content_revisions WHERE kind='post' AND entity_id=NEW.id AND version NOT IN (SELECT version FROM content_revisions WHERE kind='post' AND entity_id=NEW.id ORDER BY version DESC LIMIT 50);
 END;
 CREATE TRIGGER posts_revision_update AFTER UPDATE ON posts WHEN OLD.title IS NOT NEW.title OR OLD.slug IS NOT NEW.slug OR OLD.content IS NOT NEW.content OR OLD.excerpt IS NOT NEW.excerpt OR OLD.category_id IS NOT NEW.category_id OR OLD.author_id IS NOT NEW.author_id OR OLD.status IS NOT NEW.status OR OLD.cover IS NOT NEW.cover BEGIN
 UPDATE content_versions SET version=version+1 WHERE kind='post' AND entity_id=NEW.id;
 INSERT INTO content_revisions(kind,entity_id,version,change_id,snapshot,actor,operation,changed_at)
 SELECT 'post',NEW.id,v.version,coalesce((SELECT change_id FROM content_write_context WHERE kind='post' AND (entity_id=NEW.id OR entity_id=0)),lower(hex(randomblob(16)))),json_object('title',NEW.title,'slug',NEW.slug,'content',NEW.content,'excerpt',NEW.excerpt,'category_id',NEW.category_id,'author_id',NEW.author_id,'status',NEW.status,'cover',NEW.cover,'created_at',NEW.created_at,'updated_at',NEW.updated_at,'tags',json((SELECT coalesce(json_group_array(tag_id),'[]') FROM (SELECT tag_id FROM post_tags WHERE post_id=NEW.id ORDER BY tag_id)))),coalesce((SELECT actor FROM content_write_context WHERE kind='post' AND (entity_id=NEW.id OR entity_id=0)),'system'),coalesce((SELECT operation FROM content_write_context WHERE kind='post' AND (entity_id=NEW.id OR entity_id=0)),'update'),unixepoch() FROM content_versions v WHERE v.kind='post' AND v.entity_id=NEW.id
 ON CONFLICT(kind,entity_id,change_id) DO UPDATE SET version=excluded.version,snapshot=excluded.snapshot,changed_at=excluded.changed_at;
 DELETE FROM content_revisions WHERE kind='post' AND entity_id=NEW.id AND version NOT IN (SELECT version FROM content_revisions WHERE kind='post' AND entity_id=NEW.id ORDER BY version DESC LIMIT 50);
 END;
 CREATE TRIGGER posts_revision_delete AFTER DELETE ON posts BEGIN
 UPDATE content_versions SET version=version+1,deleted=1 WHERE kind='post' AND entity_id=OLD.id;
 DELETE FROM content_revisions WHERE kind='post' AND entity_id=OLD.id;
 END;
 `);
 db.exec(`CREATE TRIGGER post_tags_revision_insert AFTER INSERT ON post_tags BEGIN
 UPDATE content_versions SET version=version+1 WHERE kind='post' AND entity_id=NEW.post_id;
 INSERT INTO content_revisions(kind,entity_id,version,change_id,snapshot,actor,operation,changed_at)
 SELECT 'post',p.id,v.version,coalesce((SELECT change_id FROM content_write_context WHERE kind='post' AND (entity_id=NEW.post_id OR entity_id=0)),lower(hex(randomblob(16)))),json_object('title',p.title,'slug',p.slug,'content',p.content,'excerpt',p.excerpt,'category_id',p.category_id,'author_id',p.author_id,'status',p.status,'cover',p.cover,'created_at',p.created_at,'updated_at',p.updated_at,'tags',json((SELECT coalesce(json_group_array(tag_id),'[]') FROM (SELECT tag_id FROM post_tags WHERE post_id=p.id ORDER BY tag_id)))),coalesce((SELECT actor FROM content_write_context WHERE kind='post' AND (entity_id=NEW.post_id OR entity_id=0)),'system'),coalesce((SELECT operation FROM content_write_context WHERE kind='post' AND (entity_id=NEW.post_id OR entity_id=0)),'tags'),unixepoch() FROM posts p JOIN content_versions v ON v.entity_id=NEW.post_id WHERE v.kind='post' AND p.id=NEW.post_id
 ON CONFLICT(kind,entity_id,change_id) DO UPDATE SET version=excluded.version,snapshot=excluded.snapshot,changed_at=excluded.changed_at;
 DELETE FROM content_revisions WHERE kind='post' AND entity_id=NEW.post_id AND version NOT IN (SELECT version FROM content_revisions WHERE kind='post' AND entity_id=NEW.post_id ORDER BY version DESC LIMIT 50);
 END;`);
 db.exec(`CREATE TRIGGER post_tags_revision_delete AFTER DELETE ON post_tags BEGIN
 UPDATE content_versions SET version=version+1 WHERE kind='post' AND entity_id=OLD.post_id;
 INSERT INTO content_revisions(kind,entity_id,version,change_id,snapshot,actor,operation,changed_at)
 SELECT 'post',p.id,v.version,coalesce((SELECT change_id FROM content_write_context WHERE kind='post' AND (entity_id=OLD.post_id OR entity_id=0)),lower(hex(randomblob(16)))),json_object('title',p.title,'slug',p.slug,'content',p.content,'excerpt',p.excerpt,'category_id',p.category_id,'author_id',p.author_id,'status',p.status,'cover',p.cover,'created_at',p.created_at,'updated_at',p.updated_at,'tags',json((SELECT coalesce(json_group_array(tag_id),'[]') FROM (SELECT tag_id FROM post_tags WHERE post_id=p.id ORDER BY tag_id)))),coalesce((SELECT actor FROM content_write_context WHERE kind='post' AND (entity_id=OLD.post_id OR entity_id=0)),'system'),coalesce((SELECT operation FROM content_write_context WHERE kind='post' AND (entity_id=OLD.post_id OR entity_id=0)),'tags'),unixepoch() FROM posts p JOIN content_versions v ON v.entity_id=OLD.post_id WHERE v.kind='post' AND p.id=OLD.post_id
 ON CONFLICT(kind,entity_id,change_id) DO UPDATE SET version=excluded.version,snapshot=excluded.snapshot,changed_at=excluded.changed_at;
 DELETE FROM content_revisions WHERE kind='post' AND entity_id=OLD.post_id AND version NOT IN (SELECT version FROM content_revisions WHERE kind='post' AND entity_id=OLD.post_id ORDER BY version DESC LIMIT 50);
 END;`);
 db.exec(`
 INSERT INTO content_versions SELECT 'page',id,1,0 FROM pages;
 INSERT INTO content_revisions SELECT 'page',p.id,1,'baseline',json_object('title',p.title,'slug',p.slug,'content',p.content,'status',p.status,'footer_visible',p.footer_visible,'menu_order',p.menu_order,'layout',p.layout,'created_at',p.created_at,'updated_at',p.updated_at),'migration','baseline',unixepoch() FROM pages p;
 CREATE TRIGGER pages_revision_insert AFTER INSERT ON pages BEGIN
 INSERT INTO content_versions VALUES('page',NEW.id,1,0) ON CONFLICT(kind,entity_id) DO UPDATE SET version=version+1,deleted=0;
 INSERT INTO content_revisions(kind,entity_id,version,change_id,snapshot,actor,operation,changed_at)
 SELECT 'page',NEW.id,v.version,coalesce((SELECT change_id FROM content_write_context WHERE kind='page' AND (entity_id=NEW.id OR entity_id=0)),lower(hex(randomblob(16)))),json_object('title',NEW.title,'slug',NEW.slug,'content',NEW.content,'status',NEW.status,'footer_visible',NEW.footer_visible,'menu_order',NEW.menu_order,'layout',NEW.layout,'created_at',NEW.created_at,'updated_at',NEW.updated_at),coalesce((SELECT actor FROM content_write_context WHERE kind='page' AND (entity_id=NEW.id OR entity_id=0)),'system'),coalesce((SELECT operation FROM content_write_context WHERE kind='page' AND (entity_id=NEW.id OR entity_id=0)),'create'),unixepoch() FROM content_versions v WHERE v.kind='page' AND v.entity_id=NEW.id
 ON CONFLICT(kind,entity_id,change_id) DO UPDATE SET version=excluded.version,snapshot=excluded.snapshot,changed_at=excluded.changed_at;
 DELETE FROM content_revisions WHERE kind='page' AND entity_id=NEW.id AND version NOT IN (SELECT version FROM content_revisions WHERE kind='page' AND entity_id=NEW.id ORDER BY version DESC LIMIT 50);
 END;
 CREATE TRIGGER pages_revision_update AFTER UPDATE ON pages WHEN OLD.title IS NOT NEW.title OR OLD.slug IS NOT NEW.slug OR OLD.content IS NOT NEW.content OR OLD.status IS NOT NEW.status OR OLD.footer_visible IS NOT NEW.footer_visible OR OLD.menu_order IS NOT NEW.menu_order OR OLD.layout IS NOT NEW.layout BEGIN
 UPDATE content_versions SET version=version+1 WHERE kind='page' AND entity_id=NEW.id;
 INSERT INTO content_revisions(kind,entity_id,version,change_id,snapshot,actor,operation,changed_at)
 SELECT 'page',NEW.id,v.version,coalesce((SELECT change_id FROM content_write_context WHERE kind='page' AND (entity_id=NEW.id OR entity_id=0)),lower(hex(randomblob(16)))),json_object('title',NEW.title,'slug',NEW.slug,'content',NEW.content,'status',NEW.status,'footer_visible',NEW.footer_visible,'menu_order',NEW.menu_order,'layout',NEW.layout,'created_at',NEW.created_at,'updated_at',NEW.updated_at),coalesce((SELECT actor FROM content_write_context WHERE kind='page' AND (entity_id=NEW.id OR entity_id=0)),'system'),coalesce((SELECT operation FROM content_write_context WHERE kind='page' AND (entity_id=NEW.id OR entity_id=0)),'update'),unixepoch() FROM content_versions v WHERE v.kind='page' AND v.entity_id=NEW.id
 ON CONFLICT(kind,entity_id,change_id) DO UPDATE SET version=excluded.version,snapshot=excluded.snapshot,changed_at=excluded.changed_at;
 DELETE FROM content_revisions WHERE kind='page' AND entity_id=NEW.id AND version NOT IN (SELECT version FROM content_revisions WHERE kind='page' AND entity_id=NEW.id ORDER BY version DESC LIMIT 50);
 END;
 CREATE TRIGGER pages_revision_delete AFTER DELETE ON pages BEGIN
 UPDATE content_versions SET version=version+1,deleted=1 WHERE kind='page' AND entity_id=OLD.id;
 DELETE FROM content_revisions WHERE kind='page' AND entity_id=OLD.id;
 END;
 `);
}
