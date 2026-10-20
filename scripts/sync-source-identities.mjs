// Apply only source account status and previously verified Google bindings.
// Never creates members, grants administration or copies passwords.
import {readFileSync} from 'node:fs';
import {db,one,run} from '../src/lib/db.mjs';
const source=JSON.parse(readFileSync(process.argv[2]==='--stdin'?0:process.argv[2],'utf8'));
const errors=[];let linked=0;
db.exec('BEGIN IMMEDIATE');
try{
 for(const m of source.members){
  const member=one('SELECT * FROM members WHERE id=?',Number(m.ID_MEMBER));
  if(!member||member.login!==m.memberName||member.email.toLowerCase()!==m.emailAddress.toLowerCase())throw new Error('Source member mismatch: '+m.ID_MEMBER);
  run('UPDATE members SET source_active=? WHERE id=?',String(m.is_activated)==='1'?1:0,member.id);
 }
 for(const link of source.google_links){
  const id=Number(link.ID_MEMBER),old=one('SELECT * FROM google_accounts WHERE subject=? OR member_id=?',link.google_sub,id);
  if(!one('SELECT id FROM members WHERE id=?',id))throw new Error('Google binding has no member');
  if(old&&(old.subject!==link.google_sub||old.member_id!==id))throw new Error('Google binding conflict');
  if(!old){run('INSERT INTO google_accounts VALUES(?,?,?)',link.google_sub,id,Number(link.linked_at));linked++;}
 }
 db.exec('COMMIT');
 console.log(JSON.stringify({pass:true,members_checked:source.members.length,google_bindings_preserved:source.google_links.length,new_bindings:linked,passwords_copied:0}));
}catch(error){db.exec('ROLLBACK');throw error;}finally{db.close();}
