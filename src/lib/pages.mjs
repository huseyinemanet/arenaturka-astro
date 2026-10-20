import {db,one,all,run} from './db.mjs';
import {infoPages} from './info-pages.mjs';
import {aboutContent} from './about.mjs';
import {cleanHtml,plain,slugify} from './core.mjs';
import {RESERVED_SLUGS,INFO_SLUGS} from './urls.mjs';

db.exec(`CREATE TABLE IF NOT EXISTS pages(id INTEGER PRIMARY KEY,title TEXT NOT NULL,slug TEXT NOT NULL UNIQUE,content TEXT NOT NULL,status TEXT NOT NULL CHECK(status IN ('draft','published','trash')),footer_visible INTEGER NOT NULL DEFAULT 1,menu_order INTEGER NOT NULL DEFAULT 0,layout TEXT NOT NULL DEFAULT 'standard',created_at INTEGER NOT NULL,updated_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS page_slug_history(slug TEXT PRIMARY KEY,page_id INTEGER NOT NULL REFERENCES pages(id) ON DELETE CASCADE);`);
// Import once. Removing every page must never restore the original content.
if(!one("SELECT value FROM settings WHERE key='pages_initialized'")){
 db.exec('BEGIN IMMEDIATE');
 try{
  const order=['hakkimizda','cerez-politikasi','kullanim-kosullari','gizlilik','iletisim','reklam','dmca','yorum-kurallari'];
  const now=Math.floor(Date.now()/1000);
  for(const [slug,item] of Object.entries(infoPages))run('INSERT OR IGNORE INTO pages(title,slug,content,status,footer_visible,menu_order,layout,created_at,updated_at) VALUES(?,?,?,\'published\',?,?,?,?,?)',item.title,slug,slug==='hakkimizda'?aboutContent:item.content,slug==='yorum-kurallari'?0:1,(order.indexOf(slug)+1)*10,slug==='hakkimizda'?'about':'standard',now,now);
  run("INSERT INTO settings(key,value) VALUES('pages_initialized','1')");db.exec('COMMIT');
 }catch(error){db.exec('ROLLBACK');throw error;}
}
export const publishedPages=()=>all("SELECT * FROM pages WHERE status='published' ORDER BY menu_order,title,id");
/** @returns {import('./db-types').PageRow | undefined} */
export const pageBySlug=slug=>one("SELECT * FROM pages WHERE slug=? AND status!='trash'",slug);
export function savePage(input){
 const id=Number(input.id||0),existing=id?one('SELECT * FROM pages WHERE id=?',id):null;
 if(!Number.isSafeInteger(id)||id<0)return {error:'Geçersiz sayfa.',status:400};
 if(id&&!existing)return {error:'Sayfa bulunamadı.',status:404};
 const title=String(input.title||'').trim(),content=cleanHtml(input.content),slug=slugify(input.slug||title),status=String(input.status),order=existing?.menu_order??(one("SELECT COALESCE(MAX(menu_order),0)+10 n FROM pages WHERE status!='trash'").n);
 if(!title||title.length>300||!plain(content)||!['draft','published'].includes(status))return {error:'Başlık, içerik ve durum geçerli olmalı.',status:400};
 if((RESERVED_SLUGS.has(slug)&&!INFO_SLUGS.includes(slug))||one('SELECT id FROM posts WHERE slug=?',slug)||one('SELECT post_id FROM post_slug_history WHERE slug=?',slug)||one('SELECT id FROM pages WHERE slug=? AND id!=?',slug,id)||one('SELECT page_id FROM page_slug_history WHERE slug=? AND page_id!=?',slug,id))return {error:'Bu bağlantı başka bir içerikte kullanılıyor veya site için ayrılmış. Farklı bir adres seçin.',status:409};
 const now=Math.floor(Date.now()/1000);
 db.exec('BEGIN IMMEDIATE');
 try{
  let target=id;
  if(existing){
   if(existing.slug!==slug){run('DELETE FROM page_slug_history WHERE slug=? AND page_id=?',slug,id);run('INSERT OR REPLACE INTO page_slug_history(slug,page_id) VALUES(?,?)',existing.slug,id);}
   // Preserve the original about-page markup when unchanged; sanitize edits.
   run('UPDATE pages SET title=?,slug=?,content=?,status=?,footer_visible=?,menu_order=?,updated_at=? WHERE id=?',title,slug,input.content===existing.content?existing.content:content,status,input.footer_visible==='1'?1:0,order,now,id);
  }else target=Number(run('INSERT INTO pages(title,slug,content,status,footer_visible,menu_order,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?)',title,slug,content,status,input.footer_visible==='1'?1:0,order,now,now).lastInsertRowid);
  db.exec('COMMIT');return {id:target};
 }catch(error){db.exec('ROLLBACK');throw error;}
}
export function changePageState(id,action){
 const page=one('SELECT * FROM pages WHERE id=?',id);if(!page)return {error:'Sayfa bulunamadı.',status:404};
 if(!['trash-page','restore-page','delete-page'].includes(action))return {error:'Geçersiz işlem.',status:400};
 if(action==='delete-page'){
  if(page.status!=='trash')return {error:'Kalıcı silmeden önce sayfayı çöpe taşıyın.',status:409};
  run('DELETE FROM pages WHERE id=?',id);
 }else run('UPDATE pages SET status=?,updated_at=? WHERE id=?',action==='trash-page'?'trash':'draft',Math.floor(Date.now()/1000),id);
 return {ok:true};
}

export function reorderPages(order,previous){
 const valid=value=>Array.isArray(value)&&value.length>0&&value.length<=10000&&value.every(id=>Number.isSafeInteger(id)&&id>0)&&new Set(value).size===value.length;
 if(!valid(order)||!valid(previous)||order.length!==previous.length||order.some(id=>!previous.includes(id)))return {error:'Geçersiz sayfa sıralaması.',status:400};
 db.exec('BEGIN IMMEDIATE');
 try{
  const current=all("SELECT id FROM pages WHERE status!='trash' ORDER BY menu_order,title,id").map(p=>p.id);
  if(JSON.stringify(current)!==JSON.stringify(previous)){db.exec('ROLLBACK');return {error:'Sayfa listesi değişti. Sayfayı yenileyip tekrar sıralayın.',status:409};}
  order.forEach((id,index)=>run('UPDATE pages SET menu_order=? WHERE id=?',(index+1)*10,id));
  db.exec('COMMIT');return {ok:true};
 }catch(error){db.exec('ROLLBACK');throw error;}
}
