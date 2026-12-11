import type {APIContext} from 'astro';
import {likeVisitor,guestLikeIdentity,likeState,setPostLike} from '../../../lib/post-likes.mjs';
import {readMemberSession} from '../../../lib/member-auth.mjs';
import {writeDatabase} from '../../../lib/db-write.mjs';
import {databaseFailure} from '../../../lib/database-admission.mjs';
const json=(data:unknown,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'private, no-store',...(status===429?{'Retry-After':'60'}:{})}});
const idFor=(params:APIContext['params'])=>/^[1-9]\d*$/.test(params.id||'')&&Number.isSafeInteger(Number(params.id))?Number(params.id):0;
function identity(cookies:APIContext['cookies']){
 const member=readMemberSession(cookies.get('arena_member')?.value,undefined,{upgrade:false});
 return member?{actor:'member:'+member.member_id,csrf:member.csrf,memberId:member.member_id}:null;
}
export function GET({params,cookies,url}:APIContext){
 const id=idFor(params);if(!id||!likeState(id,''))return json({error:'Yazı bulunamadı.'},404);
 const actor=identity(cookies)||likeVisitor(cookies,url),state=likeState(id,actor.actor);
 return json({...state,liked:!!state?.liked,csrf:actor.csrf});
}
async function body(request:Request){
 if(request.headers.get('content-type')?.split(';')[0].trim()!=='application/json')return null;
 if(Number(request.headers.get('content-length')||0)>1024)return null;
 const reader=request.body?.getReader();if(!reader)return null;
 let size=0;const chunks:Uint8Array[]=[];
 try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>1024){await reader.cancel();return null;}chunks.push(value);}return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(Buffer.concat(chunks)));}catch{return null;}finally{reader.releaseLock();}
}
export async function POST({params,cookies,url,request}:APIContext){
 if(request.headers.get('origin')!==url.origin||request.headers.get('sec-fetch-site')==='cross-site')return json({error:'Geçersiz istek kaynağı.'},403);
 const id=idFor(params),input=await body(request);
 if(!id||typeof input?.liked!=='boolean'||typeof input?.csrf!=='string'||input.csrf.length!==64)return json({error:'Geçersiz beğeni isteği.'},400);
 const original=identity(cookies)||guestLikeIdentity(cookies);
 if(!original||original.csrf!==input.csrf)return json({error:'Sayfayı yenileyip tekrar dene.'},403);
 try{
  const result=await writeDatabase(()=>{
   const actor=identity(cookies)||guestLikeIdentity(cookies);
   if(!actor||actor.actor!==original.actor||actor.csrf!==input.csrf)return {error:'Oturum değişti. Sayfayı yenile.',status:403};
   return setPostLike(id,actor.actor,'memberId' in actor?actor.memberId:null,input.liked,(request.headers.get('x-real-ip')||'unknown').slice(0,128));
  },{signal:request.signal});
  return result?.error?json({error:result.error},Number(result.status)):json({...result,liked:!!result?.liked});
 }catch(error){const failure=databaseFailure(error);if(failure)return json({error:failure.error},failure.status);throw error;}
}
