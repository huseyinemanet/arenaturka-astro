import type {APIContext} from 'astro';
import {safeEqual} from '../../../lib/core.mjs';
import {adminUnauthorized} from '../../../lib/admin-authorization.mjs';
import {createNewsroomToken,revokeNewsroomToken,newsroomTokenStatus,NEWSROOM_TOKEN_DAYS} from '../../../lib/newsroom-token.mjs';

// Administrator-only management of the automation credential. The token itself
// is never accepted here (the middleware grants it to the draft and media
// endpoints only), so a leaked token cannot renew or extend itself.
const headers={'Cache-Control':'private, no-store'};
const reply=(body:Record<string,unknown>,status=200)=>Response.json(body,{status,headers});
const isHuman=(admin:NonNullable<App.Locals['admin']>)=>!('auth_kind' in admin&&admin.auth_kind==='newsroom');

export const GET=({locals}:Pick<APIContext,'locals'>)=>{
 const admin=locals.admin;if(!admin||!isHuman(admin))return adminUnauthorized();
 return reply({ok:true,csrf:admin.csrf,...newsroomTokenStatus(),lifetime_days:NEWSROOM_TOKEN_DAYS});
};

export const POST=async({request,locals}:Pick<APIContext,'request'|'locals'>)=>{
 const admin=locals.admin;if(!admin||!isHuman(admin))return adminUnauthorized();
 if(!request.headers.get('content-type')?.toLowerCase().startsWith('application/json'))return reply({ok:false,code:'invalid',message:'JSON gövdesi gerekli.'},415);
 let body:{csrf?:unknown;action?:unknown};
 try{body=JSON.parse(await request.text());}catch{return reply({ok:false,code:'invalid',message:'Geçersiz JSON.'},400);}
 if(typeof body?.csrf!=='string'||!safeEqual(body.csrf,admin.csrf))return reply({ok:false,code:'csrf',message:'Oturum doğrulaması başarısız'},403);
 if(body.action==='create'){
  const created=await createNewsroomToken();
  return reply({ok:true,token:created.token,expires_at:created.expires_at,note:'Bu değer yalnız şimdi gösterilir.'},201);
 }
 if(body.action==='revoke'){await revokeNewsroomToken();return reply({ok:true,revoked:true});}
 return reply({ok:false,code:'invalid',message:'Geçersiz işlem.'},400);
};
