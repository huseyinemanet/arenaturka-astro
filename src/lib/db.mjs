import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
export const DATA_DIR = resolve(process.env.DATA_DIR || './data');
mkdirSync(DATA_DIR,{recursive:true});
export const db=new DatabaseSync(resolve(DATA_DIR,'arena.sqlite'));
db.exec(`PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;
CREATE TABLE IF NOT EXISTS members(id INTEGER PRIMARY KEY,login TEXT NOT NULL,display_name TEXT NOT NULL,email TEXT NOT NULL DEFAULT '',registered_at INTEGER NOT NULL,role TEXT NOT NULL DEFAULT 'member');
CREATE TABLE IF NOT EXISTS categories(id INTEGER PRIMARY KEY,name TEXT NOT NULL,description TEXT NOT NULL DEFAULT '',slug TEXT NOT NULL UNIQUE);
CREATE TABLE IF NOT EXISTS posts(id INTEGER PRIMARY KEY,title TEXT NOT NULL,slug TEXT NOT NULL UNIQUE,content TEXT NOT NULL,excerpt TEXT NOT NULL DEFAULT '',category_id INTEGER NOT NULL REFERENCES categories(id),author_id INTEGER NOT NULL REFERENCES members(id),status TEXT NOT NULL DEFAULT 'published' CHECK(status IN ('published','draft','archived')),created_at INTEGER NOT NULL,updated_at INTEGER NOT NULL,cover TEXT,source_message_id INTEGER UNIQUE,source_hash TEXT,search_text TEXT NOT NULL DEFAULT '');
CREATE TABLE IF NOT EXISTS comments(id INTEGER PRIMARY KEY,post_id INTEGER NOT NULL REFERENCES posts(id),author_id INTEGER NOT NULL REFERENCES members(id),author_name TEXT NOT NULL,content TEXT NOT NULL,created_at INTEGER NOT NULL,status TEXT NOT NULL DEFAULT 'approved' CHECK(status IN ('approved','hidden')),source_hash TEXT);
CREATE TABLE IF NOT EXISTS guest_comments(id INTEGER PRIMARY KEY,post_id INTEGER NOT NULL REFERENCES posts(id),author_name TEXT NOT NULL,author_email TEXT NOT NULL DEFAULT '',content TEXT NOT NULL,created_at INTEGER NOT NULL,status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','approved','hidden')),request_hash TEXT UNIQUE NOT NULL);
CREATE INDEX IF NOT EXISTS guest_comments_post ON guest_comments(post_id,status,created_at);
CREATE TABLE IF NOT EXISTS comment_limits(fingerprint TEXT PRIMARY KEY,window_start INTEGER NOT NULL,last_at INTEGER NOT NULL,count INTEGER NOT NULL);
CREATE VIEW IF NOT EXISTS comment_entries AS SELECT id,post_id,author_id,author_name,content,created_at,status,source_hash,'source' origin FROM comments UNION ALL SELECT -id,post_id,NULL,author_name,content,created_at,status,NULL,'guest' origin FROM guest_comments;
CREATE TABLE IF NOT EXISTS media(id INTEGER PRIMARY KEY,filename TEXT NOT NULL UNIQUE,original_url TEXT,sha256 TEXT NOT NULL,mime TEXT NOT NULL,size INTEGER NOT NULL,created_at INTEGER NOT NULL,alt TEXT NOT NULL DEFAULT '');
CREATE TABLE IF NOT EXISTS tags(id INTEGER PRIMARY KEY,name TEXT NOT NULL,normalized TEXT NOT NULL UNIQUE,letter TEXT NOT NULL,source_usage_count INTEGER NOT NULL,created_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS post_tags(post_id INTEGER NOT NULL REFERENCES posts(id),tag_id INTEGER NOT NULL REFERENCES tags(id),PRIMARY KEY(post_id,tag_id));
CREATE INDEX IF NOT EXISTS post_tags_tag ON post_tags(tag_id,post_id);
CREATE TABLE IF NOT EXISTS source_hashtag_relations(id INTEGER PRIMARY KEY,tag_id INTEGER NOT NULL REFERENCES tags(id),message_id INTEGER NOT NULL,post_id INTEGER NOT NULL REFERENCES posts(id));
CREATE TABLE IF NOT EXISTS admins(id INTEGER PRIMARY KEY,username TEXT NOT NULL UNIQUE,password_hash TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS sessions(token_hash TEXT PRIMARY KEY,admin_id INTEGER NOT NULL REFERENCES admins(id),csrf TEXT NOT NULL,expires_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS login_attempts(ip TEXT PRIMARY KEY,attempts INTEGER NOT NULL DEFAULT 0,window_start INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS error_logs(id INTEGER PRIMARY KEY AUTOINCREMENT,created_at INTEGER NOT NULL,status INTEGER NOT NULL,method TEXT NOT NULL,url TEXT NOT NULL,actor TEXT NOT NULL,ip TEXT NOT NULL,message TEXT NOT NULL,stack TEXT NOT NULL DEFAULT '',request_id TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS error_logs_date ON error_logs(created_at);
CREATE TABLE IF NOT EXISTS settings(key TEXT PRIMARY KEY,value TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS posts_date ON posts(status,created_at DESC);
CREATE INDEX IF NOT EXISTS posts_category ON posts(category_id,status);
CREATE INDEX IF NOT EXISTS comments_post ON comments(post_id,created_at);
CREATE INDEX IF NOT EXISTS posts_author ON posts(author_id);
CREATE TABLE IF NOT EXISTS post_slug_history(slug TEXT PRIMARY KEY,post_id INTEGER NOT NULL REFERENCES posts(id),created_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS google_accounts(subject TEXT PRIMARY KEY,member_id INTEGER NOT NULL UNIQUE REFERENCES members(id),linked_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS member_sessions(token_hash TEXT PRIMARY KEY,member_id INTEGER NOT NULL REFERENCES members(id),csrf TEXT NOT NULL,expires_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS oauth_states(state_hash TEXT PRIMARY KEY,browser_hash TEXT NOT NULL,verifier TEXT NOT NULL,nonce TEXT NOT NULL,return_to TEXT NOT NULL,expires_at INTEGER NOT NULL);
`);
db.exec(`CREATE TABLE IF NOT EXISTS member_login_history(login TEXT PRIMARY KEY COLLATE NOCASE,member_id INTEGER NOT NULL REFERENCES members(id));
CREATE TABLE IF NOT EXISTS member_account_actions(token_hash TEXT PRIMARY KEY,member_id INTEGER NOT NULL REFERENCES members(id),session_hash TEXT NOT NULL,action TEXT NOT NULL CHECK(action IN ('email','username','close')),stage TEXT NOT NULL CHECK(stage IN ('current','new')),old_email TEXT NOT NULL,old_login TEXT NOT NULL,new_value TEXT NOT NULL,expires_at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS member_account_actions_member ON member_account_actions(member_id);`);
if(!db.prepare('PRAGMA table_info(guest_comments)').all().some(c=>c.name==='author_email'))db.exec("ALTER TABLE guest_comments ADD COLUMN author_email TEXT NOT NULL DEFAULT ''");
if(!db.prepare('PRAGMA table_info(members)').all().some(c=>c.name==='source_active'))db.exec('ALTER TABLE members ADD COLUMN source_active INTEGER NOT NULL DEFAULT 1');
if(!db.prepare('PRAGMA table_info(guest_comments)').all().some(c=>c.name==='member_id')){
 db.exec('BEGIN IMMEDIATE');
 try{db.exec('ALTER TABLE guest_comments ADD COLUMN member_id INTEGER REFERENCES members(id); DROP VIEW comment_entries; CREATE VIEW comment_entries AS SELECT id,post_id,author_id,author_name,content,created_at,status,source_hash,\'source\' origin FROM comments UNION ALL SELECT -id,post_id,member_id,author_name,content,created_at,status,NULL,\'guest\' origin FROM guest_comments; COMMIT');}catch(error){db.exec('ROLLBACK');throw error;}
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
 db.exec('BEGIN IMMEDIATE');
 try{
  const insert=db.prepare("INSERT OR IGNORE INTO member_groups(name,kind,color,min_comments) VALUES(?,'automatic',?,?)");
  for(const [name,color,minimum] of [['Yeni Üye','#64748b',0],['Katılımcı','#0284c7',10],['Deneyimli Üye','#7c3aed',50],['Kıdemli Üye','#c2410c',100],['Efsane Üye','#047857',500]])insert.run(name,color,minimum);
  db.prepare("INSERT INTO settings(key,value) VALUES('member_groups_initialized','1')").run();db.exec('COMMIT');
 }catch(error){db.exec('ROLLBACK');throw error;}
}
db.exec('CREATE TABLE IF NOT EXISTS member_group_sources(source_group_id INTEGER PRIMARY KEY,group_id INTEGER NOT NULL UNIQUE REFERENCES member_groups(id) ON DELETE CASCADE)');
if(!db.prepare('PRAGMA table_info(tags)').all().some(c=>c.name==='description'))db.exec("ALTER TABLE tags ADD COLUMN description TEXT NOT NULL DEFAULT ''");
/**
 * The caller owns the SQL projection; assertions are confined to this driver boundary.
 * @template {object} [T=Record<string, import('node:sqlite').SQLOutputValue>]
 * @param {string} sql
 * @param {...import('node:sqlite').SQLInputValue} args
 * @returns {T | undefined}
 */
export function one(sql,...args){return /** @type {T | undefined} */ (db.prepare(sql).get(...args));}
/**
 * @template {object} [T=Record<string, import('node:sqlite').SQLOutputValue>]
 * @param {string} sql
 * @param {...import('node:sqlite').SQLInputValue} args
 * @returns {T[]}
 */
export function all(sql,...args){return /** @type {T[]} */ (db.prepare(sql).all(...args));}
export const run=(sql,...args)=>db.prepare(sql).run(...args);
/** @returns {string} */
export function setting(key,fallback='') { return one('SELECT value FROM settings WHERE key=?',key)?.value || fallback; }
/** @returns {{posts:number,drafts:number,comments:number,members:number,categories:number,media:number}} */
export function stats() { return {posts:one("SELECT COUNT(*) n FROM posts WHERE status='published'").n,drafts:one("SELECT COUNT(*) n FROM posts WHERE status='draft'").n,comments:one('SELECT COUNT(*) n FROM comments').n,members:one('SELECT COUNT(*) n FROM members').n,categories:one('SELECT COUNT(*) n FROM categories').n,media:one('SELECT COUNT(*) n FROM media').n}; }
export {number} from './format.mjs';
export const date=(value,long=false)=>new Intl.DateTimeFormat('tr-TR',{day:'numeric',month:long?'long':'short',year:'numeric',timeZone:'Europe/Istanbul'}).format(new Date(Number(value)*1000));
export const postSelect=`SELECT p.*,c.name category,c.slug category_slug,m.display_name author,m.login author_login,(SELECT COUNT(*) FROM comment_entries x WHERE x.post_id=p.id AND x.status='approved') comment_count FROM posts p JOIN categories c ON c.id=p.category_id JOIN members m ON m.id=p.author_id`;
