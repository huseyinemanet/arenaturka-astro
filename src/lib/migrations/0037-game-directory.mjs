// The background worker populates this derived table after startup. Older
// writers invalidate the same suffix via built-in SQLite triggers.
export function up(db){
  db.exec(`
    CREATE TABLE game_directory(
      game_id INTEGER PRIMARY KEY REFERENCES games(id) ON DELETE CASCADE ON UPDATE CASCADE,
      name TEXT NOT NULL, slug TEXT NOT NULL UNIQUE
    );
    CREATE INDEX game_directory_order ON game_directory(name,game_id);
    CREATE TABLE game_directory_work(
      id INTEGER PRIMARY KEY CHECK(id=1), next_id INTEGER
    );
    INSERT INTO game_directory_work SELECT 1,min(id) FROM games;
  `);
  for(const event of ['INSERT','DELETE','UPDATE']){
    const first=event==='UPDATE'?'min(OLD.id,NEW.id)':event==='INSERT'?'NEW.id':'OLD.id';
    const changed=event==='UPDATE'?'WHEN OLD.name IS NOT NEW.name OR OLD.id IS NOT NEW.id OR OLD.igdb_id IS NOT NEW.igdb_id':'';
    db.exec(`CREATE TRIGGER directory_dirty_${event} AFTER ${event} ON games ${changed} BEGIN
      UPDATE game_directory_work SET next_id=min(ifnull(next_id,${first}),${first}) WHERE id=1;
    END`);
  }
}
