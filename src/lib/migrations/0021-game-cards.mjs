// Additive sidecars. Previous readers continue to write posts without queue APIs.
export function up(db){db.exec(`
 CREATE TABLE games(id INTEGER PRIMARY KEY,igdb_id INTEGER NOT NULL UNIQUE,name TEXT NOT NULL,url TEXT NOT NULL,cover_id TEXT NOT NULL DEFAULT '',metadata TEXT NOT NULL DEFAULT '{}',updated_at INTEGER NOT NULL DEFAULT 0,next_at INTEGER NOT NULL DEFAULT 0);
 CREATE INDEX games_refresh ON games(next_at,id);
 CREATE TABLE game_aliases(game_id INTEGER NOT NULL REFERENCES games(id) ON DELETE CASCADE,name TEXT NOT NULL,normalized TEXT NOT NULL,source TEXT NOT NULL CHECK(source IN ('igdb','local_verified')),actor TEXT NOT NULL DEFAULT '',verified_at INTEGER NOT NULL DEFAULT 0,PRIMARY KEY(game_id,normalized,source));
 CREATE INDEX game_alias_lookup ON game_aliases(normalized,game_id);
 CREATE TABLE game_match_state(post_id INTEGER PRIMARY KEY REFERENCES posts(id) ON DELETE CASCADE,generation INTEGER NOT NULL DEFAULT 1,processed_generation INTEGER NOT NULL DEFAULT 0,content_version INTEGER NOT NULL DEFAULT 0,engine TEXT NOT NULL DEFAULT '',status TEXT NOT NULL DEFAULT 'pending',reason TEXT NOT NULL DEFAULT '',priority INTEGER NOT NULL DEFAULT 0,next_at INTEGER NOT NULL DEFAULT 0,mode TEXT NOT NULL DEFAULT 'auto' CHECK(mode IN ('auto','manual','hidden')),control_version INTEGER NOT NULL DEFAULT 1,scanned_at INTEGER NOT NULL DEFAULT 0,manual_corrections INTEGER NOT NULL DEFAULT 0);
 CREATE INDEX game_match_due ON game_match_state(status,priority DESC,next_at,post_id);
 CREATE TABLE post_games(post_id INTEGER PRIMARY KEY REFERENCES posts(id) ON DELETE CASCADE,game_id INTEGER NOT NULL REFERENCES games(id),source TEXT NOT NULL CHECK(source IN ('auto','manual')),content_version INTEGER NOT NULL,generation INTEGER NOT NULL);
 CREATE INDEX post_games_game ON post_games(game_id,post_id);
 CREATE TABLE game_candidates(id INTEGER PRIMARY KEY,query TEXT NOT NULL,normalized TEXT NOT NULL UNIQUE,attempts INTEGER NOT NULL DEFAULT 0,failures INTEGER NOT NULL DEFAULT 0,next_at INTEGER NOT NULL DEFAULT 0,status TEXT NOT NULL DEFAULT 'pending',error TEXT NOT NULL DEFAULT '',game_id INTEGER REFERENCES games(id));
 CREATE INDEX game_candidates_due ON game_candidates(status,next_at,id);
 CREATE TABLE game_candidate_posts(candidate_id INTEGER NOT NULL REFERENCES game_candidates(id) ON DELETE CASCADE,post_id INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE,PRIMARY KEY(candidate_id,post_id));
 CREATE INDEX game_candidate_post ON game_candidate_posts(post_id,candidate_id);
 CREATE TABLE game_runtime(id INTEGER PRIMARY KEY CHECK(id=1),backfill_after INTEGER NOT NULL DEFAULT 0,backfill_max INTEGER NOT NULL DEFAULT 0,catalog_after INTEGER NOT NULL DEFAULT 0,catalog_epoch INTEGER NOT NULL DEFAULT 1,applied_epoch INTEGER NOT NULL DEFAULT 1,next_api_at INTEGER NOT NULL DEFAULT 0,auth_error TEXT NOT NULL DEFAULT '',engine TEXT NOT NULL DEFAULT '',control_version INTEGER NOT NULL DEFAULT 1);
 INSERT INTO game_runtime(id,backfill_max) SELECT 1,COALESCE(MAX(id),0) FROM posts;
 CREATE TABLE game_api_usage(day TEXT PRIMARY KEY,requests INTEGER NOT NULL DEFAULT 0,errors INTEGER NOT NULL DEFAULT 0,limited INTEGER NOT NULL DEFAULT 0,retries INTEGER NOT NULL DEFAULT 0);
 INSERT OR IGNORE INTO settings(key,value) VALUES('game_cards_visible','0');
 `);
 const mark=id=>`INSERT INTO game_match_state(post_id,priority) VALUES(${id},1) ON CONFLICT(post_id) DO UPDATE SET generation=generation+1,status='pending',priority=1,next_at=0;`;
 db.exec(`CREATE TRIGGER game_post_insert AFTER INSERT ON posts BEGIN ${mark('NEW.id')} END;
 CREATE TRIGGER game_post_update AFTER UPDATE ON posts BEGIN ${mark('NEW.id')} END;`);
 for(const event of ['INSERT','DELETE'])db.exec(`CREATE TRIGGER game_tags_${event.toLowerCase()} AFTER ${event} ON post_tags BEGIN ${mark(event==='INSERT'?'NEW.post_id':'OLD.post_id')} END;`);
}
