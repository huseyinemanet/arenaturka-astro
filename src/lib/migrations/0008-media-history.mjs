export function up(db){
 db.exec(`
 CREATE TABLE media_versions(media_id INTEGER PRIMARY KEY,version INTEGER NOT NULL,deleted INTEGER NOT NULL DEFAULT 0);
 CREATE TABLE media_revisions(media_id INTEGER NOT NULL,version INTEGER NOT NULL,snapshot TEXT NOT NULL,actor TEXT NOT NULL,operation TEXT NOT NULL,changed_at INTEGER NOT NULL,PRIMARY KEY(media_id,version));
 CREATE TABLE media_write_context(id INTEGER PRIMARY KEY CHECK(id=1),actor TEXT NOT NULL,operation TEXT NOT NULL);
 CREATE TABLE media_job_changes(job_id INTEGER NOT NULL,kind TEXT NOT NULL,entity_id INTEGER NOT NULL,before_snapshot TEXT NOT NULL,after_version INTEGER NOT NULL,outcome TEXT NOT NULL DEFAULT '',PRIMARY KEY(job_id,kind,entity_id));
 INSERT INTO media_versions SELECT id,1,0 FROM media;
 INSERT INTO media_revisions SELECT id,1,json_object('title',title,'alt',alt,'caption',caption,'description',description),'migration','baseline',unixepoch() FROM media;
 CREATE TRIGGER media_revision_insert AFTER INSERT ON media BEGIN
 INSERT INTO media_versions VALUES(NEW.id,1,0) ON CONFLICT(media_id) DO UPDATE SET version=version+1,deleted=0;
 INSERT INTO media_revisions SELECT NEW.id,version,json_object('title',NEW.title,'alt',NEW.alt,'caption',NEW.caption,'description',NEW.description),'system','create',unixepoch() FROM media_versions WHERE media_id=NEW.id;
 END;
 CREATE TRIGGER media_revision_update AFTER UPDATE ON media WHEN OLD.title IS NOT NEW.title OR OLD.alt IS NOT NEW.alt OR OLD.caption IS NOT NEW.caption OR OLD.description IS NOT NEW.description OR OLD.filename IS NOT NEW.filename OR OLD.cloudinary_url IS NOT NEW.cloudinary_url OR OLD.original_url IS NOT NEW.original_url BEGIN
 UPDATE media_versions SET version=version+1 WHERE media_id=NEW.id;
 INSERT INTO media_revisions SELECT NEW.id,version,json_object('title',NEW.title,'alt',NEW.alt,'caption',NEW.caption,'description',NEW.description),coalesce((SELECT actor FROM media_write_context WHERE id=1),'system'),coalesce((SELECT operation FROM media_write_context WHERE id=1),'update'),unixepoch() FROM media_versions WHERE media_id=NEW.id;
 DELETE FROM media_revisions WHERE media_id=NEW.id AND version NOT IN (SELECT version FROM media_revisions WHERE media_id=NEW.id ORDER BY version DESC LIMIT 50);
 END;
 CREATE TRIGGER media_revision_delete AFTER DELETE ON media BEGIN
 UPDATE media_versions SET version=version+1,deleted=1 WHERE media_id=OLD.id;
 DELETE FROM media_revisions WHERE media_id=OLD.id;
 UPDATE media_job_changes SET before_snapshot='{}' WHERE kind='media' AND entity_id=OLD.id;
 DELETE FROM media_job_changes WHERE job_id IN (SELECT id FROM background_jobs WHERE kind='media' AND resource_id=OLD.id);
 END;
 CREATE TRIGGER posts_media_receipts_delete AFTER DELETE ON posts BEGIN
 UPDATE media_job_changes SET before_snapshot='{}' WHERE kind='post' AND entity_id=OLD.id;
 END;
 `);
}
