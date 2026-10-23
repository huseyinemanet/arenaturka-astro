import {writeDatabase} from '../db-write.mjs';
import {retryDatabaseWrite} from '../database-admission.mjs';
import {retryMemberMail} from '../member-mail-queue.mjs';
import {retryContactMail} from '../contact-mail.mjs';
import {run} from '../db.mjs';
import {digest} from '../core.mjs';
import type {ManagementActionInput} from './types';

export async function sessionAction({locals,redirect,cookies,admin,action,form}:ManagementActionInput):Promise<Response | undefined>{
 if(action==='retry-contact-mail'){const result=await retryDatabaseWrite(()=>retryContactMail(Number(form.get('id'))));if(result.error)return new Response(result.error,{status:result.status});return redirect('/admin/bakim#iletisim-epostalari',303);}
 if(action==='retry-member-mail'){const result=await retryDatabaseWrite(()=>retryMemberMail(Number(form.get('id'))));if(result.error)return new Response(result.error,{status:result.status});return redirect('/admin/bakim#epostalar',303);}
 if(action==='logout'){
  await writeDatabase(()=>{
   if(locals.member)run('DELETE FROM member_sessions WHERE token_hash=?',locals.member.token_hash);
   const rawAdmin=cookies.get('arena_admin')?.value;
   if(rawAdmin)run('DELETE FROM sessions WHERE token_hash=?',digest(rawAdmin));
   run('DELETE FROM sessions WHERE token_hash=?',admin.token_hash);
  });
  cookies.delete('arena_member',{path:'/'});cookies.delete('arena_admin',{path:'/'});return redirect('/admin/giris',303);
 }
}
