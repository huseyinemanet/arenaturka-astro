import {roles} from './roles.mjs';
import {withMemberWrite,identityActor,clearIdentityActor} from './member-identity.mjs';
import './member-credentials.mjs';
import {db,one,run} from './db.mjs';

export function createMember(input,now=Math.floor(Date.now()/1000),actor='system'){
 const login=String(input.login||'').trim(),displayName=String(input.display_name||'').trim(),email=String(input.email||'').trim().toLowerCase(),groupId=Number(input.group_id||0);
 if(!/^[a-zA-Z0-9][a-zA-Z0-9._-]{2,39}$/.test(login))return {error:'Kullanıcı adı 3–40 karakter olmalı; harf, rakam, nokta, tire veya alt çizgi kullanın.',status:400};
 if(!displayName||displayName.length>60||/[\u0000-\u001f\u007f]/.test(displayName))return {error:'Görünen ad 1–60 karakter olmalı.',status:400};
 if(email.length>254||!/^[^\s@\u0000-\u001f\u007f]+@[^\s@\u0000-\u001f\u007f]+\.[^\s@\u0000-\u001f\u007f]+$/.test(email))return {error:'Geçerli bir e-posta adresi girin.',status:400};
 if(!Number.isSafeInteger(groupId)||groupId<0)return {error:'Geçerli bir üye grubu seçin.',status:400};
 db.exec('BEGIN IMMEDIATE');
 try{
  if(one('SELECT id FROM members WHERE lower(login)=lower(?)',login)||one('SELECT member_id FROM member_login_history WHERE login=? COLLATE NOCASE',login)){db.exec('ROLLBACK');return {error:'Bu kullanıcı adı zaten kullanılıyor.',status:409};}
  if(one('SELECT id FROM members WHERE lower(email)=?',email)){db.exec('ROLLBACK');return {error:'Bu e-posta adresi zaten kullanılıyor.',status:409};}
  if(groupId&&!one("SELECT id FROM member_groups WHERE id=? AND kind='manual'",groupId)){db.exec('ROLLBACK');return {error:'Geçerli bir özel grup seçin.',status:400};}
  identityActor(actor,'admin-create');
  const result=run("INSERT INTO members(login,display_name,email,registered_at,role,source_active,assigned_group_id) VALUES(?,?,?,?,'member',1,?)",login,displayName,email,now,groupId||null);
  clearIdentityActor();db.exec('COMMIT');return {saved:true,id:Number(result.lastInsertRowid)};
 }catch(error){db.exec('ROLLBACK');throw error;}
}

export function updateMember(input,{actor='system',allowRoleChange=false}={}){
 return withMemberWrite(Number(input.id),input.version,actor,'admin-update',()=>updateMemberFields(input,allowRoleChange));
}
function updateMemberFields(input,allowRoleChange){
 const id=Number(input.id),login=String(input.login||'').trim(),displayName=String(input.display_name||'').trim(),email=String(input.email||'').trim().toLowerCase(),groupId=Number(input.group_id||0);
 if(!Number.isSafeInteger(id)||id<1)return {error:'Geçerli bir üye seçin.',status:400};
 if(!displayName||displayName.length>60||/[\u0000-\u001f\u007f]/.test(displayName))return {error:'Görünen ad 1–60 karakter olmalı.',status:400};
 if(email&&(email.length>254||!/^[^\s@\u0000-\u001f\u007f]+@[^\s@\u0000-\u001f\u007f]+\.[^\s@\u0000-\u001f\u007f]+$/.test(email)))return {error:'Geçerli bir e-posta adresi girin.',status:400};
 if(!Number.isSafeInteger(groupId)||groupId<0)return {error:'Geçerli bir üye grubu seçin.',status:400};
 {
  const fail=(error,status)=>({error,status});
  const existing=one('SELECT * FROM members WHERE id=?',id);
  if(!existing)return fail('Üye bulunamadı.',404);
  const role=input.role===undefined?existing.role:String(input.role);
  if(role!==existing.role){
   if(!allowRoleChange)return fail('Yetki değiştirme izni gerekiyor.',403);
   if(!Object.hasOwn(roles,role))return fail('Geçerli bir yetki seç.',400);
   if(existing.source_active!==1)return fail('Kapalı hesaba yetki verilemez.',409);
   if(existing.role==='admin'&&one("SELECT COUNT(*) n FROM members WHERE role='admin' AND source_active=1").n<=1)return fail('Son aktif yöneticinin yetkisi kaldırılamaz.',409);
  }
  // Preserve unchanged legacy handles while validating newly entered handles.
  if(login!==existing.login&&!/^[a-zA-Z0-9][a-zA-Z0-9._-]{2,39}$/.test(login))return fail('Kullanıcı adı 3–40 karakter olmalı; harf, rakam, nokta, tire veya alt çizgi kullanın.',400);
  if(one('SELECT id FROM members WHERE lower(login)=lower(?) AND id!=?',login,id)||(login!==existing.login&&one('SELECT member_id FROM member_login_history WHERE login=? COLLATE NOCASE',login)))return fail('Bu kullanıcı adı zaten kullanılıyor.',409);
  if(email&&one('SELECT id FROM members WHERE lower(email)=? AND id!=?',email,id))return fail('Bu e-posta adresi zaten kullanılıyor.',409);
  if(groupId&&!one("SELECT id FROM member_groups WHERE id=? AND kind='manual'",groupId))return fail('Geçerli bir özel grup seçin.',400);
  if(input.avatar_media_id!==undefined){
   const mediaId=Number(input.avatar_media_id);
   if(!Number.isSafeInteger(mediaId)||mediaId<1||!one("SELECT id FROM media WHERE id=? AND mime LIKE 'image/%'",mediaId))return fail('Geçerli bir avatar görseli seç.',400);
   run('INSERT INTO member_avatars(member_id,media_id) VALUES(?,?) ON CONFLICT(member_id) DO UPDATE SET media_id=excluded.media_id',id,mediaId);
  }
  const loginChanged=login!==existing.login;
  const emailChanged=email!==String(existing.email||'').trim().toLowerCase();
  if(loginChanged)run('INSERT OR IGNORE INTO member_login_history(login,member_id) VALUES(?,?)',existing.login,id);
  run('UPDATE members SET login=?,display_name=?,email=?,assigned_group_id=?,role=? WHERE id=?',login,displayName,email,groupId||null,role,id);
  if(emailChanged||loginChanged){
   run('DELETE FROM member_auth_tokens WHERE member_id=? OR email=? OR email=?',id,String(existing.email||'').trim().toLowerCase(),email);
   run('DELETE FROM member_account_actions WHERE member_id=?',id);
   run('DELETE FROM member_sessions WHERE member_id=?',id);
  }
  if(emailChanged){
   // An administrative address replacement is not mailbox verification. Even a
   // previously verified address must complete recovery before password login.
   run('DELETE FROM member_credentials WHERE member_id=?',id);
   run('DELETE FROM google_accounts WHERE member_id=?',id);
   run('DELETE FROM member_sessions WHERE member_id=?',id);
  }
  return {saved:true,id};
 }
}
