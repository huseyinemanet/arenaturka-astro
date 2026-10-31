// Additive; binds a hashed automation event key to the draft it created. No
// foreign key: a binding outlives permanent deletion so a retry never recreates it.
export function up(db){
 db.exec(`
 CREATE TABLE newsroom_drafts(event_key_hash TEXT PRIMARY KEY CHECK(length(event_key_hash)=64),post_id INTEGER NOT NULL,request_hash TEXT NOT NULL CHECK(length(request_hash)=64),change_id TEXT NOT NULL,created_at INTEGER NOT NULL,updated_at INTEGER NOT NULL);
 CREATE INDEX newsroom_drafts_post ON newsroom_drafts(post_id);
 `);
}
