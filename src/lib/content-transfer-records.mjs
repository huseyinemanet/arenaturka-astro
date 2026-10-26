import {validCover} from './asset-identity.mjs';
import {cleanHtml,plain,searchable} from './core.mjs';
import {tagInput} from './tags.mjs';
import {RESERVED_SLUGS,INFO_SLUGS} from './urls.mjs';
import {withContentWrite} from './content-history.mjs';
import {validateAlbumContent} from './albums.mjs';
import {safeName} from './content-package.mjs';
const slugOK=value=>typeof value==='string'&&/^[a-z0-9][a-z0-9-]{0,199}$/.test(value);
const text=(value,max)=>typeof value==='string'&&value.trim().length>0&&value.length<=max;
export const imageTypes={'image/jpeg':'jpg','image/png':'png','image/webp':'webp','image/gif':'gif','image/avif':'avif'};
export function imageSignature(data,mime){return mime==='image/jpeg'?data[0]===255&&data[1]===216&&data[2]===255:mime==='image/png'?data.subarray(0,8).equals(Buffer.from('89504e470d0a1a0a','hex')):mime==='image/webp'?data.subarray(0,4).toString()==='RIFF'&&data.subarray(8,12).toString()==='WEBP':mime==='image/gif'?/^GIF8[79]a/.test(data.subarray(0,6).toString()):mime==='image/avif'?data.subarray(4,8).toString()==='ftyp'&&/^(avif|avis)$/.test(data.subarray(8,12).toString()):false;}
export function recordKey(kind,p){return String(kind==='tags'?p.normalized:kind==='media'?p.filename:kind==='albums'?p.id:p.slug||'').slice(0,240);}
export function inspectRecord(db,pkg,transferId,kind,p){
 const bad=detail=>({state:'invalid',target:'',detail}),found=(id)=>({state:'existing',target:String(id),detail:'Mevcut kayıt korunacak.'}),fresh={state:'new',target:'',detail:''};
 if(kind==='categories'){if(!text(p.name,150)||!slugOK(p.slug)||String(p.description||'').length>6000)return bad('Kategori bilgileri geçersiz.');const r=db.prepare('SELECT id FROM categories WHERE slug=?').get(p.slug);return r?found(r.id):fresh;}
 if(kind==='tags'){if(typeof p.normalized==='string'&&p.normalized.length<=240){const existing=db.prepare('SELECT id FROM tags WHERE normalized=?').get(p.normalized);if(existing)return found(existing.id);}const tag=tagInput(p);if(tag.error)return bad(tag.error);const r=db.prepare('SELECT id FROM tags WHERE normalized=? OR name=? COLLATE NOCASE').get(tag.normalized,tag.name);return r?found(r.id):fresh;}
 if(kind==='media'){
  if(!safeName(p.filename)||!imageTypes[p.mime]||!text(p.sha256,64)||!/^[a-f0-9]{64}$/.test(p.sha256))return bad('Görsel türü veya dosya bilgileri geçersiz.');
  const r=db.prepare('SELECT id FROM media WHERE filename=? OR sha256=?').get(p.filename,p.sha256);if(r)return found(r.id);
  if(!pkg.prepare('SELECT 1 FROM files WHERE name=?').get(p.filename))return bad('Görsel dosyası pakette yok. Görselleri dahil ederek dışa aktarın.');return fresh;
 }
 if(kind==='albums'){
  if(!/^[a-f0-9]{32}$/.test(String(p.id))||!text(p.name,150)||!Array.isArray(p.items)||p.items.length>200||new Set(p.items.map(String)).size!==p.items.length)return bad('Albüm bilgileri geçersiz.');
  const r=db.prepare('SELECT id FROM media_albums WHERE id=?').get(p.id);if(r)return found(r.id);
  for(const id of p.items){const item=db.prepare("SELECT state FROM content_transfer_items WHERE transfer_id=? AND kind='media' AND source_id=?").get(transferId,String(id));if(!item||['invalid','error'].includes(item.state))return bad('Albümdeki bir görsel aktarılamıyor.');}return fresh;
 }
 if(!['posts','pages'].includes(kind))return bad('Desteklenmeyen içerik.');
 if(!slugOK(p.slug))return bad('İçerik adresi geçersiz.');
 const existingContent=db.prepare(`SELECT id FROM ${kind} WHERE slug=?`).get(p.slug);if(existingContent)return found(existingContent.id);
 if(!text(p.title,300)||typeof p.content!=='string'||!plain(cleanHtml(p.content)))return bad('Başlık, adres veya içerik geçersiz.');
 if(p.cover&&!validCover(String(p.cover)))return bad('Kapak görseli bağlantısı desteklenmiyor.');
 if(p.sponsored)return bad('Sponsorlu içerik otomatik aktarılmaz; ödeme ve yayın kaydı ayrıca değerlendirilmelidir.');
 const same=db.prepare(`SELECT id FROM ${kind} WHERE slug=?`).get(p.slug);if(same)return found(same.id);
 const other=kind==='posts'?'pages':'posts',history=kind==='posts'?'post_slug_history':'page_slug_history';
 if((RESERVED_SLUGS.has(p.slug)&&!(kind==='pages'&&INFO_SLUGS.includes(p.slug)))||db.prepare(`SELECT 1 FROM ${other} WHERE slug=?`).get(p.slug)||db.prepare('SELECT 1 FROM '+history+' WHERE slug=?').get(p.slug)||db.prepare('SELECT 1 FROM '+(kind==='posts'?'page_slug_history':'post_slug_history')+' WHERE slug=?').get(p.slug))return bad('Bu adres başka bir içerikte kullanılıyor veya site için ayrılmış.');
 if(kind==='posts'){
  const category=db.prepare("SELECT state FROM content_transfer_items WHERE transfer_id=? AND kind='categories' AND source_id=?").get(transferId,String(p.category_id));
  if(!category||['invalid','error'].includes(category.state)||!Array.isArray(p.tags)||p.tags.length>1000)return bad('Kategori veya etiket bağlantıları geçersiz.');
  for(const id of p.tags){const tag=db.prepare("SELECT state FROM content_transfer_items WHERE transfer_id=? AND kind='tags' AND source_id=?").get(transferId,String(id));if(!tag||['invalid','error'].includes(tag.state))return bad('İçeriğin bir etiketi aktarılamıyor.');}
 }
 const refs=new Set((p.content+' '+(p.cover||'')).matchAll(/\/media\/([^\s"'<>?#)]+)/g).map(m=>m[1]));
 if(refs.size>1000)return bad('İçerikte çok fazla görsel bağlantısı var.');
 for(const name of refs){if(db.prepare('SELECT 1 FROM media WHERE filename=?').get(name))continue;const r=db.prepare("SELECT state FROM content_transfer_items WHERE transfer_id=? AND kind='media' AND lookup_key=?").get(transferId,name);if(!r||['invalid','error'].includes(r.state))return bad('İçerikteki yerel bir görsel pakette veya kütüphanede bulunamadı.');}
 for(const m of p.content.matchAll(/arena-album-ref-([a-f0-9]{32})/g)){if(db.prepare('SELECT 1 FROM media_albums WHERE id=?').get(m[1]))continue;const a=db.prepare("SELECT state FROM content_transfer_items WHERE transfer_id=? AND kind='albums' AND source_id=?").get(transferId,m[1]);if(!a||['invalid','error'].includes(a.state))return bad('İçerikteki albüm aktarılamıyor.');}
 return fresh;
}
export function applyRecord(db,pkg,transfer,record,authorId){
 const {kind,payload:p}=record,check=inspectRecord(db,pkg,transfer.id,kind,p);
 if(check.state!=='new')return check;
 const at=Math.floor(Date.now()/1000),map=(kind,id)=>db.prepare("SELECT target_id FROM content_transfer_items WHERE transfer_id=? AND kind=? AND source_id=? AND state IN ('created','existing')").get(transfer.id,kind,String(id))?.target_id;
 let target;
 if(kind==='categories')target=db.prepare('INSERT INTO categories(name,description,slug) VALUES(?,?,?)').run(p.name,String(p.description||''),p.slug).lastInsertRowid;
 if(kind==='tags'){const tag=tagInput(p);target=db.prepare('INSERT INTO tags(name,normalized,letter,description,source_usage_count,created_at) VALUES(?,?,?,?,0,?)').run(tag.name,tag.normalized,tag.letter,tag.description,at).lastInsertRowid;}
 if(kind==='media'){
  const file=pkg.prepare('SELECT * FROM files WHERE name=?').get(p.filename),filename=file.sha.slice(0,24)+'.'+imageTypes[p.mime];
  const existing=db.prepare('SELECT id,sha256 FROM media WHERE filename=? OR sha256=?').get(filename,file.sha);
  if(existing){if(existing.sha256!==file.sha)return {state:'invalid',target:'',detail:'Görsel adı mevcut başka bir dosyayla çakışıyor.'};return {state:'existing',target:String(existing.id),detail:'Aynı görsel korundu.'};}
  target=db.prepare('INSERT INTO media(filename,sha256,mime,size,created_at,alt,title,caption,description) VALUES(?,?,?,?,?,?,?,?,?)').run(filename,file.sha,p.mime,file.size,at,String(p.alt||'').slice(0,2000),String(p.title||'').slice(0,300),String(p.caption||'').slice(0,3000),String(p.description||'').slice(0,6000)).lastInsertRowid;
 }
 if(kind==='albums'){
  const ids=p.items.map(id=>Number(map('media',id)));if(ids.some(id=>!id||!db.prepare('SELECT 1 FROM media WHERE id=?').get(id)))return {state:'invalid',target:'',detail:'Albümün görselleri artık mevcut değil.'};
  db.prepare('INSERT INTO media_albums(id,name,created_at,updated_at) VALUES(?,?,?,?)').run(p.id,p.name,at,at);ids.forEach((id,i)=>db.prepare('INSERT INTO media_album_items VALUES(?,?,?)').run(p.id,id,i));target=p.id;
 }
 if(kind==='posts'||kind==='pages'){
  let content=cleanHtml(p.content),cover=String(p.cover||'');
  for(const match of new Set((content+' '+cover).matchAll(/\/media\/([^\s"'<>?#)]+)/g).map(m=>m[1]))){
   const media=db.prepare("SELECT m.filename FROM content_transfer_items i JOIN media m ON m.id=CAST(i.target_id AS INTEGER) WHERE i.transfer_id=? AND i.kind='media' AND i.lookup_key=? AND i.state IN ('created','existing')").get(transfer.id,match);
   if(media){content=content.split('/media/'+match).join('/media/'+media.filename);cover=cover.split('/media/'+match).join('/media/'+media.filename);}
  }
  const album=validateAlbumContent(content);if(album.error)return {state:'invalid',target:'',detail:album.error};content=album.content;
  const category=Number(map('categories',p.category_id)),tags=kind==='posts'?p.tags.map(id=>Number(map('tags',id))):[];
  if(kind==='posts'&&(!db.prepare('SELECT 1 FROM categories WHERE id=?').get(category)||!db.prepare('SELECT 1 FROM members WHERE id=?').get(authorId)||tags.some(id=>!id||!db.prepare('SELECT 1 FROM tags WHERE id=?').get(id))))return {state:'invalid',target:'',detail:'Yazar, kategori veya etiket artık mevcut değil.'};
  const created=Number.isSafeInteger(p.created_at)&&p.created_at>0&&p.created_at<=at+86400?p.created_at:at;
  const result=withContentWrite(kind==='posts'?'post':'page',0,0,transfer.actor,'content-import',()=>{
   const result=kind==='posts'?db.prepare("INSERT INTO posts(title,slug,content,excerpt,category_id,author_id,status,created_at,updated_at,cover,search_text) VALUES(?,?,?,?,?,?,'draft',?,?,?,?)").run(p.title,p.slug,content,String(p.excerpt||'').slice(0,500),category,authorId,created,at,cover||null,searchable(p.title+' '+plain(content))):db.prepare("INSERT INTO pages(title,slug,content,status,footer_visible,menu_order,layout,created_at,updated_at) VALUES(?,?,?,'draft',0,0,'standard',?,?)").run(p.title,p.slug,content,created,at);
   const id=Number(result.lastInsertRowid);if(kind==='posts')for(const tag of new Set(tags))db.prepare('INSERT INTO post_tags VALUES(?,?)').run(id,tag);return {id};
  },{transaction:false});
  if(result.error)return {state:'invalid',target:'',detail:result.error};target=result.id;
 }
 return {state:'created',target:String(target),detail:''};
}
