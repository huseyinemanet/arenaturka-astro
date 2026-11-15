import type {APIContext} from 'astro';
import {safeEqual} from '../../../lib/core.mjs';
import {adminUnauthorized} from '../../../lib/admin-authorization.mjs';
import {uploadLimitMB} from '../../../lib/site-settings.mjs';
import {fetchRemoteImage,RemoteImageError} from '../../../lib/remote-image.mjs';
import {storeImage,MediaStoreError} from '../../../lib/media-store.mjs';

// Draft-only newsroom image import: fetch one publisher image by URL and add it
// to the media library exactly like a manual upload (content-addressed, so a
// retry or the same file returns the existing item). It changes no post, page,
// album or publication state; the editor or save-draft then references the URL.
const headers={'Cache-Control':'private, no-store'};
const reply=(body:Record<string,unknown>,status=200)=>Response.json(body,{status,headers});
const FIELDS=new Set(['csrf','source_url','alt']);

export const POST=async({request,locals}:Pick<APIContext,'request'|'locals'>)=>{
 const admin=locals.admin;if(!admin)return adminUnauthorized();
 if(!request.headers.get('content-type')?.toLowerCase().startsWith('application/json'))return reply({ok:false,code:'invalid',message:'JSON gövdesi gerekli.'},415);
 const raw=await request.text();
 if(Buffer.byteLength(raw)>8*1024)return reply({ok:false,code:'too_large',message:'İstek çok büyük.'},413);
 let body:Record<string,unknown>;
 try{body=JSON.parse(raw);}catch{return reply({ok:false,code:'invalid',message:'Geçersiz JSON.'},400);}
 if(!body||typeof body!=='object'||Array.isArray(body))return reply({ok:false,code:'invalid',message:'JSON nesnesi gerekli.'},400);
 if(typeof body.csrf!=='string'||!safeEqual(body.csrf,admin.csrf))return reply({ok:false,code:'csrf',message:'Oturum doğrulaması başarısız'},403);
 const unknown=Object.keys(body).filter(key=>!FIELDS.has(key));
 if(unknown.length)return reply({ok:false,code:'invalid',message:'Desteklenmeyen alan: '+unknown.slice(0,5).join(', ')},400);
 const alt=typeof body.alt==='string'?body.alt.trim():'';
 if(!alt||alt.length>300||/[\u0000-\u001f\u007f]/.test(alt))return reply({ok:false,code:'invalid',message:'1-300 karakterlik alternatif metin gerekli.'},400);
 if(typeof body.source_url!=='string'||body.source_url.length>2000)return reply({ok:false,code:'invalid_url',message:'Geçerli bir görsel adresi gerekli.'},400);
 let fetched;
 try{fetched=await fetchRemoteImage(body.source_url,{maxBytes:uploadLimitMB()*1024*1024});}
 catch(error){
  if(error instanceof RemoteImageError)return reply({ok:false,code:error.code,message:error.message},error.status);
  throw error;
 }
 try{
  const {existing,item}=await storeImage(fetched.bytes,{alt,now:Math.floor(Date.now()/1000)});
  return reply({ok:true,existing,item,source_url:fetched.url},existing?200:201);
 }catch(error){
  if(error instanceof MediaStoreError)return reply({ok:false,code:error.code,message:error.message},error.status);
  throw error;
 }
};
