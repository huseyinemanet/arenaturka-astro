export function up(db){
db.exec(`CREATE TABLE IF NOT EXISTS member_login_history(login TEXT PRIMARY KEY COLLATE NOCASE,member_id INTEGER NOT NULL REFERENCES members(id));
CREATE TABLE IF NOT EXISTS member_account_actions(token_hash TEXT PRIMARY KEY,member_id INTEGER NOT NULL REFERENCES members(id),session_hash TEXT NOT NULL,action TEXT NOT NULL CHECK(action IN ('email','username','close')),stage TEXT NOT NULL CHECK(stage IN ('current','new')),old_email TEXT NOT NULL,old_login TEXT NOT NULL,new_value TEXT NOT NULL,expires_at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS member_account_actions_member ON member_account_actions(member_id);`);
if(!db.prepare('PRAGMA table_info(guest_comments)').all().some(c=>c.name==='author_email'))db.exec("ALTER TABLE guest_comments ADD COLUMN author_email TEXT NOT NULL DEFAULT ''");
if(!db.prepare('PRAGMA table_info(members)').all().some(c=>c.name==='source_active'))db.exec('ALTER TABLE members ADD COLUMN source_active INTEGER NOT NULL DEFAULT 1');
if(!db.prepare('PRAGMA table_info(guest_comments)').all().some(c=>c.name==='member_id')){
 db.exec('ALTER TABLE guest_comments ADD COLUMN member_id INTEGER REFERENCES members(id); DROP VIEW comment_entries; CREATE VIEW comment_entries AS SELECT id,post_id,author_id,author_name,content,created_at,status,source_hash,\'source\' origin FROM comments UNION ALL SELECT -id,post_id,member_id,author_name,content,created_at,status,NULL,\'guest\' origin FROM guest_comments');
}
if(!db.prepare('PRAGMA table_info(media)').all().some(c=>c.name==='cloudinary_url'))db.exec('ALTER TABLE media ADD COLUMN cloudinary_url TEXT');
// The public metadata lookup searches all three aliases with OR. Each branch
// needs an index so rendering cards does not scan the complete media library.
db.exec('CREATE TABLE IF NOT EXISTS member_avatars(member_id INTEGER PRIMARY KEY REFERENCES members(id) ON DELETE CASCADE,media_id INTEGER REFERENCES media(id) ON DELETE SET NULL)');
db.exec('CREATE INDEX IF NOT EXISTS media_original_url ON media(original_url); CREATE INDEX IF NOT EXISTS media_cloudinary_url ON media(cloudinary_url)');
for(const column of ['title','caption','description'] )if(!db.prepare('PRAGMA table_info(media)').all().some(c=>c.name===column))db.exec("ALTER TABLE media ADD COLUMN "+column+" TEXT NOT NULL DEFAULT ''");
db.exec(`CREATE TABLE IF NOT EXISTS member_groups(id INTEGER PRIMARY KEY,name TEXT NOT NULL COLLATE NOCASE UNIQUE,description TEXT NOT NULL DEFAULT '',kind TEXT NOT NULL CHECK(kind IN ('automatic','manual')),color TEXT NOT NULL DEFAULT '#64748b',min_comments INTEGER,CHECK((kind='automatic' AND min_comments IS NOT NULL AND min_comments>=0) OR (kind='manual' AND min_comments IS NULL)));
CREATE UNIQUE INDEX IF NOT EXISTS member_groups_threshold ON member_groups(min_comments) WHERE kind='automatic';
CREATE INDEX IF NOT EXISTS comments_member_status ON comments(author_id,status);
CREATE INDEX IF NOT EXISTS guest_comments_member_status ON guest_comments(member_id,status);`);
if(!db.prepare('PRAGMA table_info(members)').all().some(c=>c.name==='assigned_group_id'))db.exec('ALTER TABLE members ADD COLUMN assigned_group_id INTEGER REFERENCES member_groups(id) ON DELETE SET NULL');
// Seed once, so deleting every group never recreates defaults after a restart.
if(!db.prepare("SELECT value FROM settings WHERE key='member_groups_initialized'").get()){
  const insert=db.prepare("INSERT OR IGNORE INTO member_groups(name,kind,color,min_comments) VALUES(?,'automatic',?,?)");
  for(const [name,color,minimum] of [['Yeni Üye','#64748b',0],['Katılımcı','#0284c7',10],['Deneyimli Üye','#7c3aed',50],['Kıdemli Üye','#c2410c',100],['Efsane Üye','#047857',500]])insert.run(name,color,minimum);
  db.prepare("INSERT INTO settings(key,value) VALUES('member_groups_initialized','1')").run();
}
db.exec('CREATE TABLE IF NOT EXISTS member_group_sources(source_group_id INTEGER PRIMARY KEY,group_id INTEGER NOT NULL UNIQUE REFERENCES member_groups(id) ON DELETE CASCADE)');
if(!db.prepare('PRAGMA table_info(tags)').all().some(c=>c.name==='description'))db.exec("ALTER TABLE tags ADD COLUMN description TEXT NOT NULL DEFAULT ''");
}
