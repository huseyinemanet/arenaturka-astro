export function up(db){
 db.exec(`CREATE TABLE category_covers(
  category_id INTEGER PRIMARY KEY REFERENCES categories(id) ON DELETE CASCADE,
  media_id INTEGER NOT NULL REFERENCES media(id) ON DELETE CASCADE
 );
 CREATE INDEX category_cover_media ON category_covers(media_id);`);
 for(const operation of ['INSERT','UPDATE','DELETE'])db.exec(`CREATE TRIGGER html_dirty_category_covers_${operation.toLowerCase()}
  AFTER ${operation} ON category_covers BEGIN
   UPDATE html_invalidation SET generation=generation+1,
    pending_since=CASE WHEN generation=acknowledged THEN unixepoch() ELSE pending_since END,
    changed_at=unixepoch(),last_source='category_covers',last_operation='${operation.toLowerCase()}' WHERE id=1;
  END;`);
}
