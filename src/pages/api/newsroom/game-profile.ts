import type {APIContext} from 'astro';
import {randomUUID} from 'node:crypto';
import {db,one,run} from '../../../lib/db.mjs';
import {safeEqual} from '../../../lib/core.mjs';
import {writeDatabase} from '../../../lib/db-write.mjs';
import {adminUnauthorized} from '../../../lib/admin-authorization.mjs';
import {profileKey,readProfileRecord,gameSlugById} from '../../../lib/games/profiles.mjs';

// Narrow contract for the newsroom automation: read a catalog game's source text
// and store its Turkish description and story. Nothing else in the profile can
// be changed here, and the editor's captured profile revision is always checked.
const headers={'Cache-Control':'private, no-store'};
const reply=(body:Record<string,unknown>,status=200)=>Response.json(body,{status,headers});
const FIELDS=new Set(['csrf','game_id','profile_revision','summary','storyline']);
const CIRCUMFLEX=/[âîûÂÎÛ]/;

export const GET=({url,locals}:Pick<APIContext,'url'|'locals'>)=>{
 const admin=locals.admin;if(!admin)return adminUnauthorized();
 const id=Number(url.searchParams.get('game_id')||0);
 if(!Number.isSafeInteger(id)||id<1)return reply({ok:false,code:'invalid',message:'Geçersiz oyun.'},400);
 const game=one<{id:number;name:string;metadata:string}>('SELECT id,name,metadata FROM games WHERE id=?',id);
 if(!game)return reply({ok:false,code:'not_found',message:'Oyun bulunamadı.',csrf:admin.csrf},404);
 let meta:{summary?:string;storyline?:string}={};
 try{meta=JSON.parse(game.metadata||'{}');}catch{/* source text is optional */}
 const profile=readProfileRecord(db,id);
 return reply({ok:true,csrf:admin.csrf,game:{id,name:game.name,url:'https://arenaturka.com/oyun/'+gameSlugById(db,id),source:{summary:String(meta.summary||''),storyline:String(meta.storyline||'')},
  profile:{summary:String(profile.summary||''),storyline:String(profile.storyline||''),revision:String(profile.revision||'')}}});
};

export const POST=async({request,locals}:Pick<APIContext,'request'|'locals'>)=>{
 const admin=locals.admin;if(!admin)return adminUnauthorized();
 if(!request.headers.get('content-type')?.toLowerCase().startsWith('application/json'))return reply({ok:false,code:'invalid',message:'JSON gövdesi gerekli.'},415);
 const raw=await request.text();
 if(Buffer.byteLength(raw)>64*1024)return reply({ok:false,code:'too_large',message:'İstek çok büyük.'},413);
 let body:Record<string,unknown>;
 try{body=JSON.parse(raw);}catch{return reply({ok:false,code:'invalid',message:'Geçersiz JSON.'},400);}
 if(!body||typeof body!=='object'||Array.isArray(body))return reply({ok:false,code:'invalid',message:'JSON nesnesi gerekli.'},400);
 if(typeof body.csrf!=='string'||!safeEqual(body.csrf,admin.csrf))return reply({ok:false,code:'csrf',message:'Oturum doğrulaması başarısız'},403);
 const unknown=Object.keys(body).filter(key=>!FIELDS.has(key));
 if(unknown.length)return reply({ok:false,code:'invalid',message:'Desteklenmeyen alan: '+unknown.slice(0,5).join(', ')},400);
 const id=Number(body.game_id),summary=typeof body.summary==='string'?body.summary.trim():'',storyline=typeof body.storyline==='string'?body.storyline.trim():'';
 if(!Number.isSafeInteger(id)||id<1||typeof body.profile_revision!=='string')return reply({ok:false,code:'invalid',message:'Oyun ve yakalanan profil sürümü gerekli.'},400);
 if(!summary&&!storyline)return reply({ok:false,code:'required_field',message:'Oyun açıklaması veya hikaye gerekli.'},400);
 if(summary.length>8000||storyline.length>8000)return reply({ok:false,code:'invalid',message:'Metin çok uzun.'},400);
 if(CIRCUMFLEX.test(summary+storyline))return reply({ok:false,code:'writing_style',message:'Düzeltme işareti (circumflex) kullanılamaz.'},400);
 const result=await writeDatabase(()=>{
  if(!one('SELECT id FROM games WHERE id=?',id))return {status:404,code:'not_found',message:'Oyun bulunamadı.'};
  const current=readProfileRecord(db,id);
  if(String(current.revision||'')!==body.profile_revision)return {status:409,code:'conflict',message:'Profil değişti; güncel sürümü inceleyin.'};
  const next={...current,...(summary?{summary}:{}),...(storyline?{storyline}:{}),revision:randomUUID()};
  run('INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value',profileKey(id),JSON.stringify(next));
  return {status:200,revision:next.revision};
 },{signal:request.signal});
 if(result.status!==200)return reply({ok:false,code:result.code,message:result.message},result.status);
 return reply({ok:true,game_id:id,revision:result.revision});
};
