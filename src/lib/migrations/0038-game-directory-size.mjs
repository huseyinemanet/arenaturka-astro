// A completed directory and its count become visible in the same commit.
// A previous release may also finish a batch, so keep this in SQLite.
export function up(db) {
  db.exec(`
    CREATE TABLE game_directory_size (
      id INTEGER PRIMARY KEY CHECK(id=1), total INTEGER NOT NULL CHECK(total>=0)
    );
    INSERT INTO game_directory_size SELECT 1,count(*) FROM game_directory;
    CREATE TRIGGER directory_publish_size AFTER UPDATE OF next_id ON game_directory_work
    WHEN NEW.next_id IS NULL
    BEGIN
      UPDATE game_directory_size SET total=(SELECT count(*) FROM game_directory) WHERE id=1;
    END;
  `);
}
