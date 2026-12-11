export function up(db){
 db.exec(`
 CREATE TABLE post_likes(post_id INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE,actor TEXT NOT NULL,member_id INTEGER REFERENCES members(id) ON DELETE CASCADE,created_at INTEGER NOT NULL,PRIMARY KEY(post_id,actor),CHECK((member_id IS NULL AND actor GLOB 'visitor:*') OR (member_id IS NOT NULL AND actor='member:'||member_id)));
 CREATE INDEX post_likes_actor ON post_likes(actor,post_id);
 CREATE TABLE post_like_claims(visitor_hash TEXT PRIMARY KEY,claimed_at INTEGER NOT NULL);
 CREATE TABLE post_like_limits(key TEXT PRIMARY KEY,window_start INTEGER NOT NULL,count INTEGER NOT NULL);
 CREATE INDEX post_like_limits_expiry ON post_like_limits(window_start);
 `);
}
