import {categoryOrderClause} from './category-order.mjs';
import {pageBySlug} from './pages.mjs';
import legacyTopics from './legacy-topics.json' with {type:'json'};
import {all,one} from './db.mjs';
import {categoryPath,archivePath,pagePath,searchPath,tagDirectoryPath,tagPath,authorPath,postPath,infoPath,legacyInfoPath,INFO_SLUGS,articleRoute,isPostSlug} from './urls.mjs';
function legacyTopicTarget(postId,messageId=0){
 const post=one("SELECT slug,source_message_id FROM posts WHERE id=? AND status='published'",postId);if(!post)return null;
 if(messageId&&messageId!==post.source_message_id){
  const comment=one("SELECT created_at,id FROM comment_entries WHERE id=? AND post_id=? AND status='approved'",messageId,postId);
  if(comment){const rank=one("SELECT COUNT(*) n FROM comment_entries WHERE post_id=? AND status='approved' AND (created_at<? OR (created_at=? AND id<=?))",postId,comment.created_at,comment.created_at,comment.id).n;const page=Math.ceil(rank/30);return postPath(post)+(page>1?'/yorumlar/sayfa/'+page:'')+'#yorum-'+messageId;}
 }
 return postPath(post);
}
export function legacyPath(url){
 // Keep the former logo URL usable by cached pages and saved links.
 // Match only this known asset; unknown legacy assets must still return 404.
 if(url.pathname==='/framer/assets/logo-symbol.svg')return '/tema/assets/logo-symbol.svg'+url.search;
 const path=url.pathname.replace(/\/+$/,'')||'/',sp=url.searchParams,page=Math.max(1,Math.min(10000,Math.floor(Number(sp.get('sayfa')||sp.get('etiket_sayfa'))||1)));
 const authorMatch=path.match(/^\/(?:yazar|profil)\/([^/]+)(\/yorumlar)?(?:\/sayfa\/([1-9]\d*))?$/);
 if(authorMatch){
  let login;try{login=decodeURIComponent(authorMatch[1]);}catch{return null;}
  const author=one('SELECT login FROM members WHERE login=? COLLATE NOCASE',login)||one('SELECT m.login FROM member_login_history h JOIN members m ON m.id=h.member_id WHERE h.login=? COLLATE NOCASE AND m.source_active=1',login);
  if(author){const base=authorPath(author)+(authorMatch[2]||'');const target=pagePath(base,Number(authorMatch[3]||1));if(target!==path||sp.has('sayfa')){const params=new URLSearchParams(sp);params.delete('sayfa');return pagePath(base,sp.has('sayfa')?page:Number(authorMatch[3]||1))+(params.size?'?'+params:'');}}
 }
 const aliasRoute=articleRoute(path);
 if(aliasRoute){const alias=one("SELECT p.slug FROM post_slug_history h JOIN posts p ON p.id=h.post_id WHERE h.slug=? AND p.status='published'",aliasRoute.slug);if(alias&&alias.slug!==aliasRoute.slug)return postPath(alias)+(aliasRoute.page>1?'/yorumlar/sayfa/'+aliasRoute.page:'')+url.search;}
 const sourceTopic=legacyTopics[path];
 if(sourceTopic){const post=one("SELECT slug FROM posts WHERE id=? AND status='published'",sourceTopic);if(post)return postPath(post);}
 if(path==='/index.php'||path==='/'){
  const topic=sp.get('topic'),board=sp.get('board');
  if(topic&&/^\d+(?:\.(?:\d+|msg\d+))?$/.test(topic)){const target=legacyTopicTarget(Number(topic.split('.')[0]),Number(topic.match(/\.msg(\d+)$/)?.[1]||0));if(target)return target;}
  if(board&&/^\d+(?:\.\d+)?$/.test(board)){const category=one('SELECT * FROM categories WHERE id=?',Number(board.split('.')[0]));if(category)return categoryPath(category);}
 }
 if(path==='/site-haritasi')return '/sitemap.xml'+url.search;
 const pageAlias=one("SELECT p.slug FROM page_slug_history h JOIN pages p ON p.id=h.page_id WHERE h.slug=? AND p.status='published'",path.slice(1));if(pageAlias)return '/'+pageAlias.slug+url.search;
 const oldInfo=legacyInfoPath(path);
 if(oldInfo)return oldInfo+url.search;
 const oldPost=path.match(/^\/yazi\/([^/]+)(\/yorumlar(?:\/sayfa\/([1-9]\d*))?)?$/),rootId=path.match(/^\/(smf-topic-\d+)(\/yorumlar(?:\/sayfa\/([1-9]\d*))?)?$/);
 const old=oldPost||rootId;
 if(old){
  let slug;try{slug=decodeURIComponent(old[1]);}catch{return null;}
  const id=slug.match(/^smf-topic-(\d+)$/);if(id){const post=one("SELECT slug FROM posts WHERE id=? AND status='published'",Number(id[1]));if(!post)return null;slug=post.slug;}
  if(!isPostSlug(slug))return null;
  const alias=one("SELECT p.slug FROM post_slug_history h JOIN posts p ON p.id=h.post_id WHERE h.slug=? AND p.status='published'",slug);if(alias)slug=alias.slug;
  const params=new URLSearchParams(sp),n=old[2]?Number(old[3]||1):page;params.delete('sayfa');
  return postPath({slug})+(n>1?'/yorumlar/sayfa/'+n:'')+(params.size?'?'+params:'');
 }
 const rootPost=articleRoute(path);
 if(rootPost&&sp.has('sayfa')){const params=new URLSearchParams(sp);params.delete('sayfa');return postPath(rootPost)+(page>1?'/yorumlar/sayfa/'+page:'')+(params.size?'?'+params:'');}
 if(rootPost&&/\/yorumlar(?:\/sayfa\/1)?$/.test(path))return postPath(rootPost)+url.search;
 if(path==='/arsiv'){const id=Number(sp.get('kategori'))||0,c=id?one('SELECT * FROM categories WHERE id=?',id):null;if(id&&!c)return null;const q=(sp.get('q')||'').slice(0,150),platform={PC:'pc',PlayStation:'playstation',Xbox:'xbox',Nintendo:'nintendo',Mobil:'mobil'}[q];return pagePath(!c&&platform?'/platform/'+platform:archivePath(q,c),page);}
 if(/\/sayfa\/1$/.test(path))return path.replace(/\/sayfa\/1$/,'').replace(/\/yorumlar$/,'');
 if(path==='/oyun')return '/oyunlar';
 if(path==='/arama'&&sp.has('q'))return searchPath((sp.get('q')||'').slice(0,150));
 if(path==='/konu-etiketleri'&&['etiket','harf','etiket_sayfa','sayfa','start'].some(k=>sp.has(k))){const n=sp.has('start')?1+Math.floor(Math.max(0,Number(sp.get('start'))||0)/60):page;return pagePath(tagDirectoryPath((sp.get('etiket')||'').replace(/^#+/,'').slice(0,150),(sp.get('harf')||'').slice(0,2)),n);}
 if(/^\/konu-etiketleri\/[^/]+$/.test(path)&&sp.has('sayfa'))return pagePath(path,page);
 const oldCategory=path.match(/^\/kategori\/smf-board-(\d+)$/);if(oldCategory){const c=one('SELECT * FROM categories WHERE id=?',Number(oldCategory[1]));return c?categoryPath(c):null;}
 return path!==url.pathname?path+(url.search||''):null;
}
/** @returns {import('./render-models').PublicRoute | null} */
export function resolvePublicRoute(path){
 let parts;try{parts=path.split('/').filter(Boolean).map(decodeURIComponent);}catch{return null;}
 if(parts.length===1&&pageBySlug(parts[0]))return {kind:'info',slug:parts[0],page:1};
 const article=articleRoute(path);if(article)return {kind:'post',...article,base:postPath(article)};
 let page=1;if(parts.at(-2)==='sayfa'){const n=parts.at(-1);if(!/^[1-9]\d*$/.test(n)||Number(n)>10000)return null;page=Number(n);parts=parts.slice(0,-2);}
 if(parts[0]==='profil'){
  if(parts.length!==2&&!(parts.length===3&&parts[2]==='yorumlar'))return null;
  const tab=parts[2]==='yorumlar'?'comments':'posts';
  const author=one('SELECT id,login,display_name FROM members WHERE login=? COLLATE NOCASE',parts[1]);
  return author?{kind:'author',author,tab,page,base:authorPath(author)+(tab==='comments'?'/yorumlar':'')}:null;
 }
 const categories=all('SELECT c.* FROM categories c ORDER BY '+categoryOrderClause);
 if(parts[0]==='konu-etiketleri'){
  if(parts.length===1)return {kind:'tag-directory',q:'',letter:'',page,base:'/konu-etiketleri'};
  if(parts.length===3&&['arama','harf'].includes(parts[1])){const q=parts[1]==='arama'?parts[2].replace(/-/g,' '):'',letter=parts[1]==='harf'?parts[2]:'';return {kind:'tag-directory',q,letter,page,base:tagDirectoryPath(q,letter)};}
  if(parts.length===2){const tag=one('SELECT * FROM tags WHERE normalized=?',parts[1]);return tag?{kind:'tag',tag,page,base:tagPath(tag)}:null;}return null;
 }
 let category=null,q='',title='',base='',kind='archive';
 if(parts.length===1&&['haberler','hileler','incelemeler'].includes(parts[0])){
  title={haberler:'Haberler',hileler:'Oyun Hileleri',incelemeler:'İncelemeler'}[parts[0]];
  if(parts[0]==='hileler'){
   category=categories.find(c=>c.name==='Oyun Hileleri');
   if(!category)return null;
  }else q=parts[0]==='incelemeler'?'inceleme':'';
  base='/'+parts[0];
 }
 else if(parts[0]==='platform'&&parts.length===2){const platforms={pc:'PC',playstation:'PlayStation',xbox:'Xbox',nintendo:'Nintendo',mobil:'Mobil'};if(!platforms[parts[1]])return null;q=platforms[parts[1]];title=q+' Haberleri';base='/platform/'+parts[1];}
 else if(parts[0]==='arama'&&parts.length===2){q=parts[1].replace(/-/g,' ').slice(0,150);title='Arama: '+q;base=searchPath(q);}
 else if(parts[0]==='kategori'&&[2,4].includes(parts.length)){category=categories.find(c=>categoryPath(c)==='/kategori/'+parts[1]);if(!category)return null;if(parts.length===4){if(parts[2]!=='arama')return null;q=parts[3].replace(/-/g,' ').slice(0,150);}title=category.name+(q?' · '+q:'');base=archivePath(q,category);}
 else return null;
 return {kind,q,category,title,base,page,categories};
}
export {loadPublicArchive} from './public-archive-data.mjs';
import {loadPublicArchive} from './public-archive-data.mjs';
import {renderPublicArchive} from './public-archive-render.mjs';

/** Compatibility entry point for existing SSR and fragment callers.
 * @param {import('./render-models').PublicRoute} route
 * @returns {import('./render-models').ArchiveRenderResult | null} */
export function publicArchive(route){
 const model=loadPublicArchive(route);
 return model?renderPublicArchive(model):null;
}
