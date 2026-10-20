export function up(db){
db.exec(`CREATE TABLE IF NOT EXISTS member_credentials(member_id INTEGER PRIMARY KEY REFERENCES members(id) ON DELETE CASCADE,password_hash TEXT NOT NULL,verified_email TEXT NOT NULL,verified_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS member_auth_tokens(token_hash TEXT PRIMARY KEY,purpose TEXT NOT NULL CHECK(purpose IN ('register','reset')),member_id INTEGER REFERENCES members(id) ON DELETE CASCADE,email TEXT NOT NULL,payload TEXT NOT NULL DEFAULT '{}',expires_at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS member_auth_token_email ON member_auth_tokens(email,purpose);
CREATE TABLE IF NOT EXISTS member_auth_limits(key TEXT PRIMARY KEY,window_start INTEGER NOT NULL,count INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS member_terms(member_id INTEGER PRIMARY KEY REFERENCES members(id) ON DELETE CASCADE,accepted_at INTEGER NOT NULL,method TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS member_google_pending(token_hash TEXT PRIMARY KEY,subject TEXT NOT NULL,email TEXT NOT NULL,return_to TEXT NOT NULL,expires_at INTEGER NOT NULL);`);
db.exec(`CREATE TABLE IF NOT EXISTS member_mail_outbox(id INTEGER PRIMARY KEY AUTOINCREMENT,payload TEXT NOT NULL,expires_at INTEGER NOT NULL,attempts INTEGER NOT NULL DEFAULT 0,available_at INTEGER NOT NULL,lease_until INTEGER NOT NULL DEFAULT 0,status TEXT NOT NULL DEFAULT 'pending',error_code TEXT NOT NULL DEFAULT '');`);
}
