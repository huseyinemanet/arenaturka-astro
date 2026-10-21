export function up(db){
 db.exec(`
 CREATE TABLE media_albums(id TEXT PRIMARY KEY CHECK(length(id)=32),name TEXT NOT NULL CHECK(length(name) BETWEEN 1 AND 150),version INTEGER NOT NULL DEFAULT 1,created_at INTEGER NOT NULL,updated_at INTEGER NOT NULL);
 CREATE TABLE media_album_items(album_id TEXT NOT NULL REFERENCES media_albums(id) ON DELETE CASCADE,media_id INTEGER NOT NULL REFERENCES media(id) ON DELETE RESTRICT,position INTEGER NOT NULL CHECK(position>=0 AND position<200),PRIMARY KEY(album_id,media_id),UNIQUE(album_id,position));
 CREATE INDEX media_album_items_media ON media_album_items(media_id);
 CREATE TABLE media_album_usage(album_id TEXT NOT NULL REFERENCES media_albums(id) ON DELETE RESTRICT,kind TEXT NOT NULL,entity_id INTEGER NOT NULL,revision INTEGER NOT NULL DEFAULT 0,PRIMARY KEY(album_id,kind,entity_id,revision));
 CREATE INDEX media_album_usage_content ON media_album_usage(kind,entity_id,revision);
 CREATE TRIGGER media_album_protect_delete BEFORE DELETE ON media_albums WHEN EXISTS(SELECT 1 FROM media_album_usage WHERE album_id=OLD.id) BEGIN SELECT RAISE(ABORT,'Album is used by content or history'); END;
 CREATE TRIGGER media_album_protect_media BEFORE DELETE ON media WHEN EXISTS(SELECT 1 FROM media_album_items WHERE media_id=OLD.id) BEGIN SELECT RAISE(ABORT,'Media belongs to an album'); END;
 `);
 // The reserved class survives the previous reader's sanitizer. Conservative
 // token matching can overprotect a literal example, but never loses a reference.
 for(const [table,kind] of [['posts','post'],['pages','page']]){
  for(const event of ['INSERT','UPDATE'])db.exec(`CREATE TRIGGER ${table}_album_${event.toLowerCase()} AFTER ${event}${event==='UPDATE'?' OF content':''} ON ${table} BEGIN
   DELETE FROM media_album_usage WHERE kind='${kind}' AND entity_id=NEW.id AND revision=0;
   INSERT INTO media_album_usage SELECT id,'${kind}',NEW.id,0 FROM media_albums WHERE instr(NEW.content,'arena-album-ref-'||id)>0;
  END;`);
  db.exec(`CREATE TRIGGER ${table}_album_delete AFTER DELETE ON ${table} BEGIN DELETE FROM media_album_usage WHERE kind='${kind}' AND entity_id=OLD.id AND revision=0; END;`);
 }
 for(const event of ['INSERT','UPDATE'])db.exec(`CREATE TRIGGER revisions_album_${event.toLowerCase()} AFTER ${event} ON content_revisions BEGIN
  ${event==='UPDATE'?'DELETE FROM media_album_usage WHERE kind=OLD.kind AND entity_id=OLD.entity_id AND revision=OLD.version;':''}
  DELETE FROM media_album_usage WHERE kind=NEW.kind AND entity_id=NEW.entity_id AND revision=NEW.version;
  INSERT INTO media_album_usage SELECT id,NEW.kind,NEW.entity_id,NEW.version FROM media_albums WHERE instr(json_extract(NEW.snapshot,'$.content'),'arena-album-ref-'||id)>0;
 END;`);
 db.exec(`CREATE TRIGGER revisions_album_delete AFTER DELETE ON content_revisions BEGIN DELETE FROM media_album_usage WHERE kind=OLD.kind AND entity_id=OLD.entity_id AND revision=OLD.version; END;`);
}
