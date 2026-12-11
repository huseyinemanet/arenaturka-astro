import {isWriter,writerPostAllowed} from '../roles.mjs';
import {publicationError} from '../partnerships.mjs';
import {validateAlbumContent} from '../albums.mjs';
import {writeDatabase} from '../db-write.mjs';
import {retryDatabaseWrite} from '../database-admission.mjs';
import {withContentWrite,contentErrorResponse,contentVersion} from '../content-history.mjs';
import {parsePostTags,replacePostTags,parseTagSelection} from '../tags.mjs';
import {validCover} from '../asset-identity.mjs';
import {editAssignment} from '../games/repository.mjs';
import {db,one,run} from '../db.mjs';
import {RESERVED_SLUGS} from '../urls.mjs';
import {slugOwner,savePostWithHistory} from '../post-slugs.mjs';
import {cleanHtml,plain,searchable,slugify} from '../core.mjs';
import {contentText} from '../content-html.mjs';
import {decodeHTML} from 'entities';
import {writingText,writingMarkup} from '../writing-style.mjs';
import type {PostRow} from '../db-types';
import {newsroomDraftGuard,bindNewsroomDraft} from '../newsroom-drafts.mjs';
import type {ManagementActionInput} from './types';

type SaveOptions = {restoring?:boolean; newsroom?:{keyHash:string; requestHash:string}};
type SaveResult = {id?:number; version?:number; error?:string; status?:number; conflict?:boolean; code?:string};

// Shared by the editor form and the draft-only newsroom endpoint. The optional
// newsroom binding adds draft-only and event-key checks inside the same write.
export async function savePost(form:FormData,{now,admin}:Pick<ManagementActionInput,'now'|'admin'>,{restoring=false,newsroom}:SaveOptions={}):Promise<SaveResult>{
 const id=Number(form.get('id'))||0,existing=id?one('SELECT * FROM posts WHERE id=?',id):null;
 if(isWriter(admin)&&id&&!writerPostAllowed(admin,existing))return {error:'Yalnızca kendi taslaklarını düzenleyebilirsin.',status:403};
 if(id&&!existing)return {error:'Haber bulunamadı',status:404};
 const gameSelection=!restoring&&form.has('post_game_id')?{
  id:Number(form.get('post_game_id')),version:newsroom?1:Number(form.get('game_control_version')),
 }:null;
 if(gameSelection&&(!Number.isSafeInteger(gameSelection.id)||gameSelection.id<0||
  !Number.isSafeInteger(gameSelection.version)||gameSelection.version<1))return {error:'Oyun seçimi geçersiz.',status:400};
 const tagSelection=form.get('tag_picker')==='1'?parseTagSelection(form):form.has('tags')?parsePostTags(form.get('tags')):null;
 if(tagSelection?.error)return {error:tagSelection.error,status:tagSelection.status};
 const title=restoring?String(form.get('title')||''):writingText(String(form.get('title')||'').trim().slice(0,300)),content=restoring?String(form.get('content')||''):writingMarkup(cleanHtml(String(form.get('content')||'')));
 const category=Number(form.get('category_id')),author=Number(form.get('author_id')),status=String(form.get('status'));
 if(isWriter(admin)&&(status!=='draft'||author!==admin.member_id))return {error:'Yalnızca kendi adına taslak kaydedebilirsin.',status:403};
 if(!title||!plain(content)||!one('SELECT id FROM categories WHERE id=?',category)||!one('SELECT id FROM members WHERE id=?',author)||!['draft','published'].includes(status))return {error:'Başlık, içerik, kategori ve yazar geçerli olmalı',status:400};
 let slug=restoring?String(form.get('slug')||''):slugify(String(form.get('slug')||title));
 if(one('SELECT id FROM pages WHERE slug=?',slug)||one('SELECT page_id FROM page_slug_history WHERE slug=?',slug)||RESERVED_SLUGS.has(slug))return {error:'Bu adres bir site sayfası için ayrılmış. Farklı bir kalıcı bağlantı seçin.',status:409};
 const owner=slugOwner(slug);
 if(owner!==undefined&&owner!==id) return {error:'Bu kalıcı bağlantı başka bir haberde kullanılıyor veya eski adresi olarak korunuyor',status:409};
 const rawCover=String(form.get('cover')||'').trim();
 if(rawCover&&!validCover(rawCover))return {error:'Geçerli bir medya veya Cloudinary bağlantısı girin',status:400};
 const cover=rawCover||null;
 const submittedExcerpt=String(form.get('excerpt')??'');
 const excerpt=restoring?submittedExcerpt:writingText((submittedExcerpt.trim()||contentText(content).slice(0,230)).slice(0,500));
 const search=searchable(title+' '+plain(content));
 let target=id;
 return retryDatabaseWrite(()=>withContentWrite('post',id,form.get('version'),admin?.username,newsroom?'newsroom-draft':restoring?'restore':'save',()=>{
  if(isWriter(admin)&&id&&!writerPostAllowed(admin,one('SELECT author_id,status FROM posts WHERE id=?',id)))return {error:'Bu taslak artık düzenlenemez.',status:403};
  const draftError=newsroom&&newsroomDraftGuard(id,newsroom);if(draftError)return draftError;
  if(one('SELECT id FROM pages WHERE slug=?',slug)||one('SELECT page_id FROM page_slug_history WHERE slug=?',slug))return {error:'Bu adres başka bir sayfaya ait.',status:409};
  if(!one('SELECT id FROM categories WHERE id=?',category)||!one('SELECT id FROM members WHERE id=?',author))return {error:'Yazar veya kategori artık mevcut değil.',status:409};
  if(tagSelection?.tags?.some(tag=>tag.id&&!one('SELECT id FROM tags WHERE id=?',tag.id)))return {error:'Seçilen etiket artık mevcut değil.',status:409};
  if(gameSelection){
   const version=id?Number(one('SELECT control_version FROM game_match_state WHERE post_id=?',id)?.control_version||1):1;
   if(!newsroom&&gameSelection.version!==version)return {error:'Oyun eşleşmesi değişti. Haberi yenileyip tekrar dene.',status:409,conflict:true};
   if(gameSelection.id&&!one('SELECT id FROM games WHERE id=?',gameSelection.id))return {error:'Seçilen oyun artık katalogda yok.',status:409};
  }
  const sponsorError=publicationError(id,status);if(sponsorError)return {error:sponsorError,status:409};
  const albumCheck=validateAlbumContent(content);if(albumCheck.error)return albumCheck;
  const saved=savePostWithHistory(existing,slug,()=>{
  if(existing)run('UPDATE posts SET title=?,slug=?,content=?,excerpt=?,category_id=?,author_id=?,status=?,cover=?,search_text=?,updated_at=? WHERE id=?',title,slug,albumCheck.content,excerpt,category,author,status,cover,search,now,id);
  else target=Number(run('INSERT INTO posts(title,slug,content,excerpt,category_id,author_id,status,cover,search_text,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)',title,slug,albumCheck.content,excerpt,category,author,status,cover,search,now,now).lastInsertRowid);
  if(tagSelection)replacePostTags(target,tagSelection.tags);
  if(gameSelection)editAssignment(db,{postId:target,contentVersion:contentVersion('post',target),
   controlVersion:newsroom?Number(one('SELECT control_version FROM game_match_state WHERE post_id=?',target)?.control_version||1):gameSelection.version,mode:gameSelection.id?'manual':'auto',gameId:gameSelection.id});
  if(isWriter(admin)&&form.get('submit_review')==='yes')run('INSERT INTO post_review_requests(post_id,member_id,submitted_at) VALUES(?,?,?) ON CONFLICT(post_id) DO UPDATE SET member_id=excluded.member_id,submitted_at=excluded.submitted_at',target,admin.member_id,now);
  if(newsroom)bindNewsroomDraft(target,newsroom,now);
  },now,{transaction:false});
  return saved?{id:target}:{error:'Bu kalıcı bağlantı başka bir habere ait',status:409};
 }));
}

const escapeText=(value:string)=>value.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
const normalized=(value:string)=>writingText(decodeHTML(value)).replace(/\s+/g,' ').trim();
// Applies plain-text block edits made on the public page to the stored HTML. Stored content separates
// paragraphs with <br> or block tags, so a block is a text run bounded by tags or the content edges.
// Rendered text is house-style normalized, so runs are compared after the same normalization and each
// old text must match exactly one run.
export function applyInlineTextEdits(content:string,edits:{from:string;to:string}[]):{content?:string;error?:string}{
 let next=content;
 for(const {from,to} of edits){
  const target=normalized(from);
  if(!target)return {error:'Boş metin bölümü değiştirilemez.'};
  const runs=[...next.matchAll(/(?<=^|>)[^<>]+(?=<|$)/g)].filter(run=>normalized(run[0])===target);
  if(runs.length!==1)return {error:runs.length?'Aynı metin birden fazla yerde var. Gelişmiş düzenleyiciyi kullan.':'Bir bölüm kayıtlı içerikle eşleşmedi. Gelişmiş düzenleyiciyi kullan.'};
  const [run]=runs,lead=run[0].match(/^\s*/)?.[0]||'',tail=run[0].match(/\s*$/)?.[0]||'';
  next=next.slice(0,run.index)+lead+escapeText(to.trim())+tail+next.slice(run.index!+run[0].length);
 }
 return {content:next};
}

export async function contentAction({request,redirect,form,action,now,admin}:ManagementActionInput,{restoring=false}={}):Promise<Response | undefined>{
 if(action==='save-post'){
  const result=await savePost(form,{now,admin},{restoring});
  if(result.error)return contentErrorResponse(result);
  const location='/admin/duzenle/'+result.id+'?kaydedildi=1';
  if(request.headers.get('accept')?.includes('application/json'))return Response.json({saved:true,location,version:result.version});
  return redirect(location,303);
 }
 if(action==='inline-edit-post'){
  const id=Number(form.get('id')),existing=Number.isSafeInteger(id)&&id>0?one<PostRow>('SELECT * FROM posts WHERE id=?',id):null;
  if(!existing)return new Response('Haber bulunamadı',{status:404});
  let edits:{from:string;to:string}[]=[];
  try{edits=JSON.parse(String(form.get('edits')||'[]'));}catch{return new Response('Geçersiz düzenleme',{status:400});}
  if(!Array.isArray(edits)||edits.length>200||edits.some(e=>typeof e?.from!=='string'||typeof e?.to!=='string'||e.to.length>5000))return new Response('Geçersiz düzenleme',{status:400});
  const applied=applyInlineTextEdits(existing.content,edits);
  if(applied.error)return new Response(applied.error,{status:409});
  const next=new FormData();
  const title=form.has('title')?String(form.get('title')):existing.title,excerpt=form.has('excerpt')?String(form.get('excerpt')):(existing.excerpt??'');
  for(const [key,value] of Object.entries({id,title,slug:existing.slug,content:applied.content,excerpt,category_id:existing.category_id,author_id:existing.author_id,status:existing.status,cover:existing.cover||'',version:form.get('version')??''}))next.set(key,String(value));
  const result=await savePost(next,{now,admin});
  if(result.error)return contentErrorResponse(result);
  return Response.json({saved:true,version:result.version});
 }
 if(action==='publish-post'){
  const id=Number(form.get('id'));
  if(!Number.isSafeInteger(id)||id<1)return new Response('Geçersiz haber',{status:400});
  const result=await retryDatabaseWrite(()=>withContentWrite('post',id,form.get('version'),admin?.username,action,()=>{
   const post=one<PostRow>('SELECT * FROM posts WHERE id=?',id);
   if(post.status!=='draft')return {error:'Yalnızca taslak haberler yayınlanabilir.',status:409};
   if(!post.title.trim()||!plain(post.content)||!one('SELECT id FROM categories WHERE id=?',post.category_id)||!one('SELECT id FROM members WHERE id=?',post.author_id))return {error:'Başlık, içerik, kategori ve yazar geçerli olmalı',status:400};
   const sponsorError=publicationError(id,'published');if(sponsorError)return {error:sponsorError,status:409};
   run("UPDATE posts SET status='published',updated_at=? WHERE id=?",now,id);
   return {};
  }));
  if(result.error)return contentErrorResponse(result);
  return redirect('/admin/haberler?durum=draft',303);
 }
 if(action==='archive-post'||action==='restore-post'){
  const result=await retryDatabaseWrite(()=>withContentWrite('post',Number(form.get('id')),form.get('version'),admin?.username,action,()=>{run('UPDATE posts SET status=?,updated_at=? WHERE id=?',action==='archive-post'?'archived':'draft',now,Number(form.get('id')));return {};}));
  if(result.error)return contentErrorResponse(result);
  return redirect('/admin/haberler?durum='+(action==='archive-post'?'archived':'draft'),303);
 }
}
