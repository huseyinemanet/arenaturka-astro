import {one} from './db.mjs';
import {principalRole} from './roles.mjs';
export function roleVerification(principal,now=Math.floor(Date.now()/1000)){
 if(principalRole(principal)!=='admin')return {error:'Yetki değiştirme izni gerekiyor.',status:403};
 const member=principal.auth_kind==='member';
 const verified=member?one('SELECT verified_at FROM admin_elevations WHERE session_hash=?',principal.token_hash)?.verified_at:one('SELECT expires_at-43200 verified_at FROM sessions WHERE token_hash=?',principal.token_hash)?.verified_at;
 if(!Number.isFinite(verified)||verified<now-600)return {error:'Yetki değiştirmeden önce yeni sekmede kimliğini doğrula, sonra bu formu yeniden kaydet.',status:401,reauthenticate:member?'/admin/dogrula?yenile=1':'/admin/giris?yenile=1'};
 return null;
}
