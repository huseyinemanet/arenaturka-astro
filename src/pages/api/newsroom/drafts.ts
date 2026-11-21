import type {APIContext} from 'astro';
import {one,all} from '../../../lib/db.mjs';
import {safeEqual} from '../../../lib/core.mjs';
import {adminUnauthorized} from '../../../lib/admin-authorization.mjs';
import {contentVersion} from '../../../lib/content-history.mjs';
import {savePost} from '../../../lib/management-actions/content';
import {NEWSROOM_BODY_LIMIT,parseNewsroomDraft,newsroomDraftForm,newsroomReplay,newsroomBinding,newsroomBindingState,newsroomKeyHash} from '../../../lib/newsroom-drafts.mjs';
import type {PostRow} from '../../../lib/db-types';

// Draft-only JSON contract for the newsroom automation. It shares the editor's
// save path, session, elevation, Origin, CSRF and captured-version checks; it
// never publishes, schedules or changes a record that is not a draft.
const headers={'Cache-Control':'private, no-store'};
const reply=(body:Record<string,unknown>,status=200)=>Response.json(body,{status,headers});
const failure=(result:{error?:string;code?:string;status?:number;conflict?:boolean;id?:number})=>reply({ok:false,code:result.conflict?'conflict':result.code||'rejected',message:result.error,...(result.id?{id:result.id}:{})},result.status||400);

function draftView(id:number){
 const post=one<PostRow>('SELECT * FROM posts WHERE id=?',id);
 if(!post)return null;
 const tags=all<{id:number;name:string}>('SELECT t.id,t.name FROM post_tags pt JOIN tags t ON t.id=pt.tag_id WHERE pt.post_id=? ORDER BY t.id',id);
 return {id:post.id,title:post.title,slug:post.slug,content:post.content,excerpt:post.excerpt,category_id:post.category_id,author_id:post.author_id,cover:post.cover,status:post.status,
  tags,game:one<{game_id:number}>('SELECT game_id FROM post_games WHERE post_id=?',id)?.game_id??null,version:contentVersion('post',id),created_at:post.created_at,updated_at:post.updated_at,editor:'/admin/duzenle/'+id,preview:'/'+post.slug+'?preview=1'};
}

export const GET=({url,locals}:Pick<APIContext,'url'|'locals'>)=>{
 const admin=locals.admin;if(!admin)return adminUnauthorized();
 const id=Number(url.searchParams.get('id')||0),key=url.searchParams.get('event_key');
 if(!Number.isSafeInteger(id)||id<0||(key!==null&&(!key.trim()||key.length>200)))return reply({ok:false,code:'invalid',message:'Geçersiz sorgu.'},400);
 const binding=key===null?undefined:newsroomBindingState(newsroomBinding(newsroomKeyHash(key.trim())));
 const draft=id?draftView(id):undefined;
 if(id&&!draft)return reply({ok:false,code:'not_found',message:'Haber bulunamadı.',csrf:admin.csrf},404);
 return reply({ok:true,csrf:admin.csrf,...(binding!==undefined?{binding}:{}),...(draft?{draft}:{})});
};

export const POST=async({request,locals}:Pick<APIContext,'request'|'locals'>)=>{
 const admin=locals.admin;if(!admin)return adminUnauthorized();
 if(!request.headers.get('content-type')?.toLowerCase().startsWith('application/json'))return reply({ok:false,code:'invalid',message:'JSON gövdesi gerekli.'},415);
 const limit=NEWSROOM_BODY_LIMIT+64*1024;
 if(Number(request.headers.get('content-length')||0)>limit)return reply({ok:false,code:'too_large',message:'İstek çok büyük.'},413);
 const raw=await request.text();
 if(Buffer.byteLength(raw)>limit)return reply({ok:false,code:'too_large',message:'İstek çok büyük.'},413);
 let body:unknown;
 try{body=JSON.parse(raw);}catch{return reply({ok:false,code:'invalid',message:'Geçersiz JSON.'},400);}
 const csrf=body&&typeof body==='object'?(body as {csrf?:unknown}).csrf:undefined;
 if(typeof csrf!=='string'||!safeEqual(csrf,admin.csrf))return reply({ok:false,code:'csrf',message:'Oturum doğrulaması başarısız'},403);
 const parsed=parseNewsroomDraft(body);
 if('error' in parsed)return failure(parsed);
 const replayed=()=>{
  const replay=newsroomReplay(parsed);
  if(!replay)return null;
  if('error' in replay)return failure(replay);
  return reply({ok:true,replayed:true,...draftSummary(replay.id)});
 };
 const early=replayed();if(early)return early;
 // An update without a slug keeps the draft's current address.
 const draft={...parsed.draft,slug:parsed.draft.slug||(parsed.draft.id?String(one<{slug:string}>('SELECT slug FROM posts WHERE id=?',parsed.draft.id)?.slug||''):'')};
 const result=await savePost(newsroomDraftForm(draft,parsed.version,admin.csrf),{now:Math.floor(Date.now()/1000),admin},{newsroom:parsed.binding});
 if(result.error){
  // A concurrent identical retry may have committed between the checks.
  if(result.status===409)return replayed()||failure(result);
  return failure(result);
 }
 return reply({ok:true,replayed:false,...draftSummary(Number(result.id))},parsed.draft.id?200:201);
};

function draftSummary(id:number){
 const view=draftView(id);
 return view?{id,version:view.version,status:view.status,slug:view.slug,editor:view.editor,preview:view.preview}:{id};
}
