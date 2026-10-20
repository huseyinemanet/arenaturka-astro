import {parsePostTags,replacePostTags,parseTagSelection} from '../tags.mjs';
import {validCover} from '../asset-identity.mjs';
import {one,run} from '../db.mjs';
import {RESERVED_SLUGS} from '../urls.mjs';
import {slugOwner,savePostWithHistory} from '../post-slugs.mjs';
import {cleanHtml,plain,searchable,slugify} from '../core.mjs';
import type {ManagementActionInput} from './types';

export async function contentAction({request,redirect,form,action,now}:ManagementActionInput):Promise<Response | undefined>{
 if(action==='save-post'){
  const id=Number(form.get('id'))||0,existing=id?one('SELECT * FROM posts WHERE id=?',id):null;
  if(id&&!existing)return new Response('Haber bulunamadı',{status:404});
  const tagSelection=form.get('tag_picker')==='1'?parseTagSelection(form):form.has('tags')?parsePostTags(form.get('tags')):null;
  if(tagSelection?.error)return new Response(tagSelection.error,{status:tagSelection.status});
  const title=String(form.get('title')||'').trim().slice(0,300),content=cleanHtml(String(form.get('content')||''));
  const category=Number(form.get('category_id')),author=Number(form.get('author_id')),status=String(form.get('status'));
  if(!title||!plain(content)||!one('SELECT id FROM categories WHERE id=?',category)||!one('SELECT id FROM members WHERE id=?',author)||!['draft','published'].includes(status))return new Response('Başlık, içerik, kategori ve yazar geçerli olmalı',{status:400});
  let slug=slugify(String(form.get('slug')||title));
  if(one('SELECT id FROM pages WHERE slug=?',slug)||one('SELECT page_id FROM page_slug_history WHERE slug=?',slug)||RESERVED_SLUGS.has(slug))return new Response('Bu adres bir site sayfası için ayrılmış. Farklı bir kalıcı bağlantı seçin.',{status:409});
  const owner=slugOwner(slug);
  if(owner!==undefined&&owner!==id) return new Response('Bu kalıcı bağlantı başka bir haberde kullanılıyor veya eski adresi olarak korunuyor',{status:409});
  const rawCover=String(form.get('cover')||'').trim();
  if(rawCover&&!validCover(rawCover))return new Response('Geçerli bir medya veya Cloudinary bağlantısı girin',{status:400});
  const cover=rawCover||null;
  const excerpt=String(form.get('excerpt')||plain(content).slice(0,230)).slice(0,500),search=searchable(title+' '+plain(content));
  let target=id;
  const saved=savePostWithHistory(existing,slug,()=>{
   if(existing)run('UPDATE posts SET title=?,slug=?,content=?,excerpt=?,category_id=?,author_id=?,status=?,cover=?,search_text=?,updated_at=? WHERE id=?',title,slug,content,excerpt,category,author,status,cover,search,now,id);
   else target=Number(run('INSERT INTO posts(title,slug,content,excerpt,category_id,author_id,status,cover,search_text,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)',title,slug,content,excerpt,category,author,status,cover,search,now,now).lastInsertRowid);
   if(tagSelection)replacePostTags(target,tagSelection.tags);
  },now);
  if(!saved)return new Response('Bu kalıcı bağlantı başka bir habere ait',{status:409});
  const location='/admin/duzenle/'+target+'?kaydedildi=1';
  if(request.headers.get('accept')?.includes('application/json'))return Response.json({saved:true,location});
  return redirect(location,303);
 }
 if(action==='archive-post'){const id=Number(form.get('id'));if(!one('SELECT id FROM posts WHERE id=?',id))return new Response('Haber bulunamadı',{status:404});run("UPDATE posts SET status='archived',updated_at=? WHERE id=?",now,id);return redirect('/admin/haberler?durum=archived',303);}
 if(action==='restore-post'){if(!one('SELECT id FROM posts WHERE id=?',Number(form.get('id'))))return new Response('Haber bulunamadı',{status:404});run("UPDATE posts SET status='draft',updated_at=? WHERE id=?",now,Number(form.get('id')));return redirect('/admin/haberler?durum=draft',303);}
 if(action==='moderate-comment'){const status=String(form.get('status'));if(!['approved','hidden'].includes(status))return new Response('Geçersiz durum',{status:400});const table=form.get('origin')==='guest'?'guest_comments':'comments',id=Math.abs(Number(form.get('id')));if(!one('SELECT id FROM '+table+' WHERE id=?',id))return new Response('Yorum bulunamadı',{status:404});run('UPDATE '+table+' SET status=? WHERE id=?',status,id);return redirect('/admin/yorumlar?kaydedildi=1',303);}
}
