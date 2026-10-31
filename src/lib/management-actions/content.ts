import {publicationError} from '../partnerships.mjs';
import {validateAlbumContent} from '../albums.mjs';
import {writeDatabase} from '../db-write.mjs';
import {retryDatabaseWrite} from '../database-admission.mjs';
import {withContentWrite,contentErrorResponse} from '../content-history.mjs';
import {parsePostTags,replacePostTags,parseTagSelection} from '../tags.mjs';
import {validCover} from '../asset-identity.mjs';
import {one,run} from '../db.mjs';
import {RESERVED_SLUGS} from '../urls.mjs';
import {slugOwner,savePostWithHistory} from '../post-slugs.mjs';
import {cleanHtml,plain,searchable,slugify} from '../core.mjs';
import type {PostRow} from '../db-types';
import {newsroomDraftGuard,bindNewsroomDraft} from '../newsroom-drafts.mjs';
import type {ManagementActionInput} from './types';

type SaveOptions = {restoring?:boolean; newsroom?:{keyHash:string; requestHash:string}};
type SaveResult = {id?:number; version?:number; error?:string; status?:number; conflict?:boolean; code?:string};

// Shared by the editor form and the draft-only newsroom endpoint. The optional
// newsroom binding adds draft-only and event-key checks inside the same write.
export async function savePost(form:FormData,{now,admin}:Pick<ManagementActionInput,'now'|'admin'>,{restoring=false,newsroom}:SaveOptions={}):Promise<SaveResult>{
 const id=Number(form.get('id'))||0,existing=id?one('SELECT * FROM posts WHERE id=?',id):null;
 if(id&&!existing)return {error:'Haber bulunamadı',status:404};
 const tagSelection=form.get('tag_picker')==='1'?parseTagSelection(form):form.has('tags')?parsePostTags(form.get('tags')):null;
 if(tagSelection?.error)return {error:tagSelection.error,status:tagSelection.status};
 const title=restoring?String(form.get('title')||''):String(form.get('title')||'').trim().slice(0,300),content=restoring?String(form.get('content')||''):cleanHtml(String(form.get('content')||''));
 const category=Number(form.get('category_id')),author=Number(form.get('author_id')),status=String(form.get('status'));
 if(!title||!plain(content)||!one('SELECT id FROM categories WHERE id=?',category)||!one('SELECT id FROM members WHERE id=?',author)||!['draft','published'].includes(status))return {error:'Başlık, içerik, kategori ve yazar geçerli olmalı',status:400};
 if(newsroom&&status!=='draft')return {error:'Bu işlem yalnız taslak kaydeder.',status:403,code:'draft_only'};
 let slug=restoring?String(form.get('slug')||''):slugify(String(form.get('slug')||title));
 if(one('SELECT id FROM pages WHERE slug=?',slug)||one('SELECT page_id FROM page_slug_history WHERE slug=?',slug)||RESERVED_SLUGS.has(slug))return {error:'Bu adres bir site sayfası için ayrılmış. Farklı bir kalıcı bağlantı seçin.',status:409};
 const owner=slugOwner(slug);
 if(owner!==undefined&&owner!==id) return {error:'Bu kalıcı bağlantı başka bir haberde kullanılıyor veya eski adresi olarak korunuyor',status:409};
 const rawCover=String(form.get('cover')||'').trim();
 if(rawCover&&!validCover(rawCover))return {error:'Geçerli bir medya veya Cloudinary bağlantısı girin',status:400};
 const cover=rawCover||null;
 const excerpt=restoring?String(form.get('excerpt')??''):String(form.get('excerpt')||plain(content).slice(0,230)).slice(0,500),search=searchable(title+' '+plain(content));
 let target=id;
 return retryDatabaseWrite(()=>withContentWrite('post',id,form.get('version'),admin?.username,newsroom?'newsroom-draft':restoring?'restore':'save',()=>{
  const draftError=newsroom&&newsroomDraftGuard(id,newsroom);if(draftError)return draftError;
  if(one('SELECT id FROM pages WHERE slug=?',slug)||one('SELECT page_id FROM page_slug_history WHERE slug=?',slug))return {error:'Bu adres başka bir sayfaya ait.',status:409};
  if(!one('SELECT id FROM categories WHERE id=?',category)||!one('SELECT id FROM members WHERE id=?',author))return {error:'Yazar veya kategori artık mevcut değil.',status:409};
  if(tagSelection?.tags?.some(tag=>tag.id&&!one('SELECT id FROM tags WHERE id=?',tag.id)))return {error:'Seçilen etiket artık mevcut değil.',status:409};
  const sponsorError=publicationError(id,status);if(sponsorError)return {error:sponsorError,status:409};
  const albumCheck=validateAlbumContent(content);if(albumCheck.error)return albumCheck;
  const saved=savePostWithHistory(existing,slug,()=>{
  if(existing)run('UPDATE posts SET title=?,slug=?,content=?,excerpt=?,category_id=?,author_id=?,status=?,cover=?,search_text=?,updated_at=? WHERE id=?',title,slug,albumCheck.content,excerpt,category,author,status,cover,search,now,id);
  else target=Number(run('INSERT INTO posts(title,slug,content,excerpt,category_id,author_id,status,cover,search_text,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)',title,slug,albumCheck.content,excerpt,category,author,status,cover,search,now,now).lastInsertRowid);
  if(tagSelection)replacePostTags(target,tagSelection.tags);
  if(newsroom)bindNewsroomDraft(target,newsroom,now);
  },now,{transaction:false});
  return saved?{id:target}:{error:'Bu kalıcı bağlantı başka bir habere ait',status:409};
 }));
}

export async function contentAction({request,redirect,form,action,now,admin}:ManagementActionInput,{restoring=false}={}):Promise<Response | undefined>{
 if(action==='save-post'){
  const result=await savePost(form,{now,admin},{restoring});
  if(result.error)return contentErrorResponse(result);
  const location='/admin/duzenle/'+result.id+'?kaydedildi=1';
  if(request.headers.get('accept')?.includes('application/json'))return Response.json({saved:true,location,version:result.version});
  return redirect(location,303);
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
 if(action==='moderate-comment'){const status=String(form.get('status'));if(!['approved','hidden'].includes(status))return new Response('Geçersiz durum',{status:400});const table=form.get('origin')==='guest'?'guest_comments':'comments',id=Math.abs(Number(form.get('id')));if(!one('SELECT id FROM '+table+' WHERE id=?',id))return new Response('Yorum bulunamadı',{status:404});await writeDatabase(()=>run('UPDATE '+table+' SET status=? WHERE id=?',status,id));return redirect('/admin/yorumlar?kaydedildi=1',303);}
}
