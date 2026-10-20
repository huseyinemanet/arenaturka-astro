import {db,one,all,run} from './db.mjs';
export const memberConflictMessage='Bu üyenin bilgileri başka bir sekmede veya hesap işleminde değişti. Girdiğin bilgiler korunuyor. Güncel kaydı yeni sekmede açıp karşılaştır; kaydetmek için güncel formu kullan.';
export const memberIdentityVersion=id=>Number(one('SELECT version FROM member_identity_versions WHERE member_id=? AND deleted=0',id)?.version||0);
export function checkMemberVersion(id,expected){
 const current=memberIdentityVersion(id);
 if(!current)return {error:'Üye bulunamadı.',status:404};
 if(!/^[1-9][0-9]*$/.test(String(expected??''))||!Number.isSafeInteger(Number(expected))||Number(expected)!==current)return {error:memberConflictMessage,status:409,conflict:true};
 return null;
}
export function identityActor(actor,operation){
 run('INSERT INTO member_identity_context VALUES(1,?,?)',String(actor||'system').slice(0,150),operation);
}
export function clearIdentityActor(){run('DELETE FROM member_identity_context');}
export function withMemberWrite(id,expected,actor,operation,change){
 if(!Number.isSafeInteger(id)||id<1)return {error:'Geçerli bir üye seçin.',status:400};
 db.exec('BEGIN IMMEDIATE');
 try{
  const conflict=checkMemberVersion(id,expected);
  if(conflict){db.exec('ROLLBACK');return conflict;}
  identityActor(actor,operation);
  const result=change();
  if(result&&typeof result.then==='function')throw new Error('Member writes must be synchronous');
  if(result?.error){db.exec('ROLLBACK');return result;}
  const version=memberIdentityVersion(id);clearIdentityActor();db.exec('COMMIT');return {...result,id,version};
 }catch(error){db.exec('ROLLBACK');throw error;}
}
/** @typedef {{version:number,actor:string,operation:string,fields:string,changed_at:number}} MemberAuditRow */
/** @returns {(Omit<MemberAuditRow,'fields'> & {fields:string[]})[]} */
export const memberAudit=id=>/** @type {MemberAuditRow[]} */(all('SELECT version,actor,operation,fields,changed_at FROM member_identity_audit WHERE member_id=? ORDER BY version DESC LIMIT 100',id)).map(row=>({...row,fields:JSON.parse(row.fields)}));
