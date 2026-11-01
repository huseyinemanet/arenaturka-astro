// Persist the second search phase across worker restarts; previous readers ignore it.
export function up(db){
 db.exec('ALTER TABLE game_candidates ADD COLUMN exact_search INTEGER NOT NULL DEFAULT 0 CHECK(exact_search IN (0,1))');
}
