export function up(db){
 db.exec(`
 CREATE TABLE member_identity_versions(member_id INTEGER PRIMARY KEY,version INTEGER NOT NULL,deleted INTEGER NOT NULL DEFAULT 0);
 CREATE TABLE member_identity_audit(member_id INTEGER NOT NULL,version INTEGER NOT NULL,actor TEXT NOT NULL,operation TEXT NOT NULL,fields TEXT NOT NULL,changed_at INTEGER NOT NULL,PRIMARY KEY(member_id,version));
 CREATE TABLE member_identity_context(id INTEGER PRIMARY KEY CHECK(id=1),actor TEXT NOT NULL,operation TEXT NOT NULL);
 CREATE TABLE member_action_versions(token_hash TEXT PRIMARY KEY REFERENCES member_account_actions(token_hash) ON DELETE CASCADE,version INTEGER NOT NULL);
 INSERT INTO member_identity_versions SELECT id,1,0 FROM members;
 INSERT INTO member_action_versions SELECT token_hash,1 FROM member_account_actions;
 `);
 // Values, passwords, subjects, session identifiers and approval tokens never
 // enter the audit log. Triggers cover writes by the previous runtime too.
 const audit=(member,fields,operation)=>`
 INSERT INTO member_identity_audit SELECT ${member},version,coalesce((SELECT actor FROM member_identity_context WHERE id=1),'system'),coalesce((SELECT operation FROM member_identity_context WHERE id=1),'${operation}'),${fields},unixepoch() FROM member_identity_versions WHERE member_id=${member};
 DELETE FROM member_identity_audit WHERE member_id=${member} AND version NOT IN (SELECT version FROM member_identity_audit WHERE member_id=${member} ORDER BY version DESC LIMIT 100);`;
 db.exec(`
 CREATE TRIGGER member_identity_insert AFTER INSERT ON members BEGIN
 INSERT INTO member_identity_versions VALUES(NEW.id,1,0) ON CONFLICT(member_id) DO UPDATE SET version=version+1,deleted=0;
 ${audit('NEW.id',"json_array('account')",'create')}
 END;
 CREATE TRIGGER member_identity_update AFTER UPDATE ON members WHEN OLD.login IS NOT NEW.login OR OLD.display_name IS NOT NEW.display_name OR OLD.email IS NOT NEW.email OR OLD.role IS NOT NEW.role OR OLD.source_active IS NOT NEW.source_active OR OLD.assigned_group_id IS NOT NEW.assigned_group_id BEGIN
 UPDATE member_identity_versions SET version=version+1 WHERE member_id=NEW.id;
 ${audit('NEW.id',`(SELECT json_group_array(value) FROM (SELECT 'login' value WHERE OLD.login IS NOT NEW.login UNION ALL SELECT 'display_name' WHERE OLD.display_name IS NOT NEW.display_name UNION ALL SELECT 'email' WHERE OLD.email IS NOT NEW.email UNION ALL SELECT 'role' WHERE OLD.role IS NOT NEW.role UNION ALL SELECT 'source_active' WHERE OLD.source_active IS NOT NEW.source_active UNION ALL SELECT 'assigned_group_id' WHERE OLD.assigned_group_id IS NOT NEW.assigned_group_id))`,'update')}
 END;
 CREATE TRIGGER member_identity_delete AFTER DELETE ON members BEGIN
 UPDATE member_identity_versions SET version=version+1,deleted=1 WHERE member_id=OLD.id;
 ${audit('OLD.id',"json_array('account')",'delete')}
 END;
 `);
 for(const [table,field] of [['member_credentials','credentials'],['google_accounts','google_link'],['member_avatars','avatar']]){
  for(const action of ['INSERT','UPDATE','DELETE']){
   const row=action==='DELETE'?'OLD':'NEW';
   const condition=action==='UPDATE'?(table==='member_credentials'?' WHEN OLD.password_hash IS NOT NEW.password_hash OR OLD.verified_email IS NOT NEW.verified_email':table==='google_accounts'?' WHEN OLD.subject IS NOT NEW.subject OR OLD.member_id IS NOT NEW.member_id':' WHEN OLD.media_id IS NOT NEW.media_id'):'';
   db.exec(`CREATE TRIGGER ${table}_identity_${action.toLowerCase()} AFTER ${action} ON ${table}${condition} BEGIN
    UPDATE member_identity_versions SET version=version+1 WHERE member_id=${row}.member_id AND deleted=0;
    ${audit(`${row}.member_id`,`json_array('${field}')`,action.toLowerCase())}
   END;`);
  }
 }
}
