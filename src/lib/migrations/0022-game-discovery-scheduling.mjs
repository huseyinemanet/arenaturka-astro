// Additive scheduling state; previous readers can still process the same data.
export function up(db){db.exec(`
 ALTER TABLE game_runtime ADD COLUMN catalog_due_at INTEGER NOT NULL DEFAULT 0;
 ALTER TABLE game_runtime ADD COLUMN catalog_changed_at INTEGER NOT NULL DEFAULT 0;
 ALTER TABLE game_runtime ADD COLUMN catalog_target_epoch INTEGER NOT NULL DEFAULT 0;
 ALTER TABLE game_runtime ADD COLUMN catalog_scan_max INTEGER NOT NULL DEFAULT 0;
`);}
