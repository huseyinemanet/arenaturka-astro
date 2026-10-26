export function up(db){db.exec(`
 CREATE TABLE content_transfers(id TEXT PRIMARY KEY,direction TEXT NOT NULL CHECK(direction IN ('export','import')),status TEXT NOT NULL,filename TEXT NOT NULL DEFAULT '',size INTEGER NOT NULL DEFAULT 0,received INTEGER NOT NULL DEFAULT 0,version INTEGER NOT NULL DEFAULT 1,options TEXT NOT NULL DEFAULT '{}',summary TEXT NOT NULL DEFAULT '{}',job_id INTEGER REFERENCES background_jobs(id),actor TEXT NOT NULL,created_at INTEGER NOT NULL,updated_at INTEGER NOT NULL);
 CREATE INDEX content_transfers_recent ON content_transfers(updated_at);
 CREATE TABLE content_transfer_chunks(transfer_id TEXT NOT NULL REFERENCES content_transfers(id) ON DELETE CASCADE,offset INTEGER NOT NULL,size INTEGER NOT NULL,sha TEXT NOT NULL,PRIMARY KEY(transfer_id,offset));
 CREATE TABLE content_transfer_items(transfer_id TEXT NOT NULL REFERENCES content_transfers(id) ON DELETE CASCADE,seq INTEGER NOT NULL,kind TEXT NOT NULL,source_id TEXT NOT NULL,state TEXT NOT NULL,target_id TEXT NOT NULL DEFAULT '',detail TEXT NOT NULL DEFAULT '',lookup_key TEXT NOT NULL DEFAULT '',label TEXT NOT NULL DEFAULT '',PRIMARY KEY(transfer_id,seq),UNIQUE(transfer_id,kind,source_id));
 CREATE INDEX content_transfer_lookup ON content_transfer_items(transfer_id,kind,lookup_key);
 `);}
