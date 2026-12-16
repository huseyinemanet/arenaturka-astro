export function up(db){
 db.exec(`
 CREATE TABLE game_releases(
 id INTEGER PRIMARY KEY AUTOINCREMENT, game_id INTEGER NOT NULL REFERENCES games ON DELETE CASCADE,
 source TEXT UNIQUE, platform TEXT NOT NULL, region TEXT NOT NULL, period TEXT NOT NULL,
 kind TEXT NOT NULL, state TEXT NOT NULL, link TEXT NOT NULL DEFAULT '', note TEXT NOT NULL DEFAULT '',
 hidden INTEGER DEFAULT 0, pinned INTEGER DEFAULT 0, locked INTEGER DEFAULT 0,
 revision INTEGER DEFAULT 1, pending TEXT DEFAULT '', updated INTEGER NOT NULL);
 CREATE INDEX release_period ON game_releases(period,hidden);
 CREATE INDEX release_game ON game_releases(game_id);
 CREATE TABLE game_release_history(id INTEGER PRIMARY KEY, release_id INTEGER REFERENCES game_releases ON DELETE CASCADE,
 before_data TEXT, after_data TEXT, actor TEXT, event TEXT, created INTEGER);
 CREATE INDEX history_release ON game_release_history(release_id,id);
 CREATE TABLE game_release_sync(id INTEGER PRIMARY KEY, visible INTEGER DEFAULT 0, enabled INTEGER DEFAULT 0,
 mail INTEGER DEFAULT 0, revision INTEGER DEFAULT 1, cursor INTEGER DEFAULT 0, next_at INTEGER DEFAULT 0,
 last_ok INTEGER DEFAULT 0,error TEXT DEFAULT '',tick INTEGER DEFAULT 0);
 INSERT INTO game_release_sync(id) VALUES(1);
 CREATE TABLE game_release_jobs(game_id INTEGER PRIMARY KEY REFERENCES games ON DELETE CASCADE, due INTEGER NOT NULL);
 CREATE INDEX release_due ON game_release_jobs(due);
 INSERT INTO game_release_jobs SELECT id,0 FROM games WHERE igdb_id>0;
 CREATE TRIGGER release_catalog AFTER INSERT ON games WHEN NEW.igdb_id>0 BEGIN
 INSERT OR IGNORE INTO game_release_jobs VALUES(NEW.id,0); END;
 CREATE TABLE game_follows(member_id INTEGER REFERENCES members ON DELETE CASCADE,game_id INTEGER REFERENCES games ON DELETE CASCADE,created INTEGER,PRIMARY KEY(member_id,game_id));
 CREATE INDEX followers ON game_follows(game_id);
 CREATE TABLE game_expectations(member_id INTEGER REFERENCES members ON DELETE CASCADE,game_id INTEGER REFERENCES games ON DELETE CASCADE,score INTEGER CHECK(score BETWEEN 1 AND 5),PRIMARY KEY(member_id,game_id));
 CREATE INDEX votes ON game_expectations(game_id);
 CREATE TABLE game_release_reminders(member_id INTEGER PRIMARY KEY REFERENCES members ON DELETE CASCADE,events TEXT DEFAULT 'change,week,day,launch',email INTEGER DEFAULT 0,platform TEXT DEFAULT '',token TEXT UNIQUE);
 CREATE TABLE game_notifications(id INTEGER PRIMARY KEY,member_id INTEGER REFERENCES members ON DELETE CASCADE,release_id INTEGER REFERENCES game_releases ON DELETE CASCADE,
 event TEXT,revision INTEGER,created INTEGER,message TEXT,seen INTEGER DEFAULT 0,mail_at INTEGER DEFAULT 0,attempts INTEGER DEFAULT 0,UNIQUE(member_id,release_id,event,revision));
 CREATE INDEX notice_mail ON game_notifications(mail_at);
 CREATE INDEX notice_member ON game_notifications(member_id,id);
 CREATE TABLE release_audit(id INTEGER PRIMARY KEY,actor TEXT,action TEXT,created INTEGER);
 `);
}
