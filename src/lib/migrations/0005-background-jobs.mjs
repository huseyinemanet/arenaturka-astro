export function up(db){
 db.exec(`CREATE TABLE IF NOT EXISTS background_jobs(
 id INTEGER PRIMARY KEY AUTOINCREMENT,kind TEXT NOT NULL CHECK(kind IN ('maintenance','media')),
 operation TEXT NOT NULL,resource_id INTEGER,payload TEXT NOT NULL DEFAULT '{}',
 status TEXT NOT NULL DEFAULT 'queued' CHECK(status IN ('queued','running','succeeded','failed')),
 phase TEXT NOT NULL DEFAULT 'Bekliyor',processed INTEGER NOT NULL DEFAULT 0,total INTEGER NOT NULL DEFAULT 0,
 checkpoint TEXT NOT NULL DEFAULT '{}',result TEXT NOT NULL DEFAULT '{}',error_code TEXT NOT NULL DEFAULT '',
 created_at INTEGER NOT NULL,updated_at INTEGER NOT NULL,owner TEXT NOT NULL DEFAULT '',lease_until INTEGER NOT NULL DEFAULT 0,attempts INTEGER NOT NULL DEFAULT 0);
 CREATE INDEX IF NOT EXISTS background_jobs_list ON background_jobs(kind,resource_id,id DESC);
 CREATE UNIQUE INDEX IF NOT EXISTS background_jobs_single_runner ON background_jobs((1)) WHERE status='running';
 CREATE TABLE IF NOT EXISTS media_metadata_versions(media_id INTEGER PRIMARY KEY REFERENCES media(id) ON DELETE CASCADE,job_id INTEGER NOT NULL);
 CREATE TABLE IF NOT EXISTS background_worker_state(id INTEGER PRIMARY KEY CHECK(id=1),pid INTEGER NOT NULL,heartbeat INTEGER NOT NULL);`);
}
