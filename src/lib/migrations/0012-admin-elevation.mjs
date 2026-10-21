export function up(db){
 db.exec(`
 CREATE TABLE admin_elevations(session_hash TEXT PRIMARY KEY REFERENCES member_sessions(token_hash) ON DELETE CASCADE,identity_version INTEGER NOT NULL,verified_at INTEGER NOT NULL,expires_at INTEGER NOT NULL CHECK(expires_at>verified_at));
 CREATE TABLE admin_oauth_flows(state_hash TEXT PRIMARY KEY REFERENCES oauth_states(state_hash) ON DELETE CASCADE,session_hash TEXT NOT NULL REFERENCES member_sessions(token_hash) ON DELETE CASCADE,identity_version INTEGER NOT NULL,created_at INTEGER NOT NULL);
 CREATE TRIGGER admin_elevation_identity_update AFTER UPDATE ON member_identity_versions BEGIN
  DELETE FROM admin_elevations WHERE session_hash IN (SELECT token_hash FROM member_sessions WHERE member_id=NEW.member_id);
  DELETE FROM admin_oauth_flows WHERE session_hash IN (SELECT token_hash FROM member_sessions WHERE member_id=NEW.member_id);
 END;
 `);
}
