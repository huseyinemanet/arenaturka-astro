export function up(db){
 db.exec(`
 CREATE TABLE member_avatar_presets(member_id INTEGER PRIMARY KEY REFERENCES members(id) ON DELETE CASCADE,preset_key TEXT NOT NULL);
 `);
 for(const action of ['INSERT','UPDATE','DELETE']){
  const row=action==='DELETE'?'OLD':'NEW';
  db.exec(`CREATE TRIGGER member_avatar_presets_identity_${action.toLowerCase()} AFTER ${action} ON member_avatar_presets ${action==='UPDATE'?'WHEN OLD.preset_key IS NOT NEW.preset_key':''} BEGIN
   UPDATE member_identity_versions SET version=version+1 WHERE member_id=${row}.member_id AND deleted=0;
   INSERT INTO member_identity_audit SELECT ${row}.member_id,version,coalesce((SELECT actor FROM member_identity_context WHERE id=1),'system'),coalesce((SELECT operation FROM member_identity_context WHERE id=1),'avatar'),json_array('avatar'),unixepoch() FROM member_identity_versions WHERE member_id=${row}.member_id;
   DELETE FROM member_identity_audit WHERE member_id=${row}.member_id AND version NOT IN (SELECT version FROM member_identity_audit WHERE member_id=${row}.member_id ORDER BY version DESC LIMIT 100);
  END;`);
 }
 // An administrator assigning a custom image wins, including in the previous image.
 for(const action of ['INSERT','UPDATE','DELETE']){
  const row=action==='DELETE'?'OLD':'NEW';
  db.exec(`CREATE TRIGGER member_avatar_custom_${action.toLowerCase()} AFTER ${action} ON member_avatars ${action==='UPDATE'?'WHEN OLD.media_id IS NOT NEW.media_id':''} BEGIN DELETE FROM member_avatar_presets WHERE member_id=${row}.member_id; END;`);
 }
}
