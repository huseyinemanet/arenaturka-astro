// Additive reporting sidecars; no changes to content or previous readers.
export function up(db){db.exec(`
 CREATE TABLE seo_opportunity_snapshot(id INTEGER PRIMARY KEY CHECK(id=1),payload TEXT NOT NULL DEFAULT '{}',updated_at INTEGER NOT NULL DEFAULT 0,requested_at INTEGER NOT NULL DEFAULT 0,attempted_at INTEGER NOT NULL DEFAULT 0,lease_until INTEGER NOT NULL DEFAULT 0,lease_owner TEXT NOT NULL DEFAULT '',error TEXT NOT NULL DEFAULT '',worker_at INTEGER NOT NULL DEFAULT 0);
 INSERT INTO seo_opportunity_snapshot(id) VALUES(1);
 CREATE TABLE seo_opportunity_reviews(key TEXT PRIMARY KEY,state TEXT NOT NULL CHECK(state IN ('open','reviewed','ignored','planned')),version INTEGER NOT NULL DEFAULT 1,updated_at INTEGER NOT NULL,actor TEXT NOT NULL);
`);}
