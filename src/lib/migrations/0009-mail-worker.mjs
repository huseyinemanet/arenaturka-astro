export function up(db){
 db.exec(`ALTER TABLE member_mail_outbox ADD COLUMN lease_owner TEXT NOT NULL DEFAULT '';
 ALTER TABLE member_mail_outbox ADD COLUMN created_at INTEGER NOT NULL DEFAULT 0;
 ALTER TABLE member_mail_outbox ADD COLUMN updated_at INTEGER NOT NULL DEFAULT 0;
 ALTER TABLE member_mail_outbox ADD COLUMN purpose TEXT NOT NULL DEFAULT '';
 ALTER TABLE member_mail_outbox ADD COLUMN recipient_hint TEXT NOT NULL DEFAULT '';
 ALTER TABLE member_mail_outbox ADD COLUMN retry_count INTEGER NOT NULL DEFAULT 0;
 CREATE INDEX member_mail_ready ON member_mail_outbox(status,available_at,lease_until,expires_at);
 CREATE TABLE member_mail_events(id INTEGER PRIMARY KEY AUTOINCREMENT,job_id INTEGER NOT NULL REFERENCES member_mail_outbox(id) ON DELETE CASCADE,event TEXT NOT NULL,code TEXT NOT NULL DEFAULT '',created_at INTEGER NOT NULL);
 CREATE INDEX member_mail_events_job ON member_mail_events(job_id,id DESC);
 CREATE TABLE member_mail_worker_state(id INTEGER PRIMARY KEY CHECK(id=1),pid INTEGER NOT NULL,heartbeat INTEGER NOT NULL,configured INTEGER NOT NULL);
 `);
}
