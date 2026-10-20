import {run} from '../db.mjs';
import {digest} from '../core.mjs';
import type {ManagementActionInput} from './types';

export async function sessionAction({locals,redirect,cookies,admin,action}:ManagementActionInput):Promise<Response | undefined>{
 if(action==='logout'){if(locals.member){run('DELETE FROM member_sessions WHERE token_hash=?',locals.member.token_hash);cookies.delete('arena_member',{path:'/'});}const rawAdmin=cookies.get('arena_admin')?.value;if(rawAdmin)run('DELETE FROM sessions WHERE token_hash=?',digest(rawAdmin));run('DELETE FROM sessions WHERE token_hash=?',admin.token_hash);cookies.delete('arena_admin',{path:'/'});return redirect('/admin/giris',303);}
}
