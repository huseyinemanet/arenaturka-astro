export function up(db){
db.exec(`CREATE TABLE IF NOT EXISTS pages(id INTEGER PRIMARY KEY,title TEXT NOT NULL,slug TEXT NOT NULL UNIQUE,content TEXT NOT NULL,status TEXT NOT NULL CHECK(status IN ('draft','published','trash')),footer_visible INTEGER NOT NULL DEFAULT 1,menu_order INTEGER NOT NULL DEFAULT 0,layout TEXT NOT NULL DEFAULT 'standard',created_at INTEGER NOT NULL,updated_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS page_slug_history(slug TEXT PRIMARY KEY,page_id INTEGER NOT NULL REFERENCES pages(id) ON DELETE CASCADE);`);
db.exec(`CREATE TABLE IF NOT EXISTS polls(
 id INTEGER PRIMARY KEY, question TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','published','trash')),
 duration_seconds INTEGER, published_at INTEGER, ends_at INTEGER, closed_at INTEGER, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS poll_options(id INTEGER PRIMARY KEY,poll_id INTEGER NOT NULL REFERENCES polls(id) ON DELETE CASCADE,label TEXT NOT NULL,position INTEGER NOT NULL,UNIQUE(poll_id,id));
CREATE TABLE IF NOT EXISTS poll_votes(poll_id INTEGER NOT NULL REFERENCES polls(id) ON DELETE CASCADE,option_id INTEGER NOT NULL,visitor_hash TEXT NOT NULL,created_at INTEGER NOT NULL,
 PRIMARY KEY(poll_id,visitor_hash),FOREIGN KEY(poll_id,option_id) REFERENCES poll_options(poll_id,id) ON DELETE CASCADE);
CREATE INDEX IF NOT EXISTS polls_public ON polls(status,published_at);
CREATE INDEX IF NOT EXISTS poll_votes_option ON poll_votes(poll_id,option_id);
CREATE TABLE IF NOT EXISTS poll_limits(fingerprint TEXT PRIMARY KEY,window_start INTEGER NOT NULL,count INTEGER NOT NULL);`);
db.exec('CREATE TABLE IF NOT EXISTS category_order(category_id INTEGER PRIMARY KEY REFERENCES categories(id) ON DELETE CASCADE,menu_order INTEGER NOT NULL)');
}
