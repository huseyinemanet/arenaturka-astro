export function up(db){
 db.exec(`
 CREATE TABLE contact_mail_outbox(
  id INTEGER PRIMARY KEY,
  token_hash TEXT NOT NULL UNIQUE,
  message_hash TEXT NOT NULL,
  payload TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','sent','failed','expired')),
  created_at INTEGER NOT NULL,updated_at INTEGER NOT NULL,expires_at INTEGER NOT NULL,
  available_at INTEGER NOT NULL,attempts INTEGER NOT NULL DEFAULT 0,
  lease_until INTEGER NOT NULL DEFAULT 0,lease_owner TEXT NOT NULL DEFAULT '',
  error_code TEXT NOT NULL DEFAULT ''
 );
 CREATE INDEX contact_mail_pending ON contact_mail_outbox(status,available_at,lease_until);
 CREATE TABLE contact_form_limits(key TEXT PRIMARY KEY,window_start INTEGER NOT NULL,count INTEGER NOT NULL);
 `);
}
