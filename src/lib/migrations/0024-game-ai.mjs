// Additive, previous runtimes can keep working without the optional AI provider.
export function up(db){db.exec(`
CREATE TABLE game_ai_runs(
 post_id INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
 content_version INTEGER NOT NULL, fingerprint TEXT NOT NULL, provider TEXT NOT NULL, status TEXT NOT NULL,
 result TEXT NOT NULL DEFAULT '{}', error TEXT NOT NULL DEFAULT '', created_at INTEGER NOT NULL,
 PRIMARY KEY(post_id,content_version,provider));
CREATE TABLE game_ai_spend(
 id INTEGER PRIMARY KEY, month TEXT NOT NULL, created_at INTEGER NOT NULL,
 status TEXT NOT NULL DEFAULT 'reserved', reserved_micros INTEGER NOT NULL,
 charged_micros INTEGER NOT NULL DEFAULT 0,input_tokens INTEGER NOT NULL DEFAULT 0,output_tokens INTEGER NOT NULL DEFAULT 0);
CREATE INDEX game_ai_spend_month ON game_ai_spend(month);
CREATE TABLE game_ai_runtime(id INTEGER PRIMARY KEY CHECK(id=1),enabled INTEGER NOT NULL DEFAULT 0,
 pilot_limit_micros INTEGER NOT NULL DEFAULT 1000000,monthly_limit_micros INTEGER NOT NULL DEFAULT 5000000,
 next_at INTEGER NOT NULL DEFAULT 0,error TEXT NOT NULL DEFAULT '');
INSERT INTO game_ai_runtime(id) VALUES(1);
`);}
