import {SECTIONS,sectionPath,sectionCategoryIds} from './sections.mjs';
import {categoryOrderClause} from './category-order.mjs';
import {pageBySlug} from './pages.mjs';
import {all,one} from './db.mjs';
import {categoryPath,archivePath,searchPath,tagDirectoryPath,tagPath,authorPath,postPath,articleRoute} from './urls.mjs';
export {legacyPath} from './legacy-path.mjs';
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
 const categories=all("SELECT c.*,COALESCE(NULLIF(m.cloudinary_url,''),'/media/'||m.filename) AS cover_url FROM categories c LEFT JOIN category_covers cc ON cc.category_id=c.id LEFT JOIN media m ON m.id=cc.media_id ORDER BY "+categoryOrderClause);
 if(parts[0]==='konu-etiketleri'){
  if(parts.length===1)return {kind:'tag-directory',q:'',letter:'',page,base:'/konu-etiketleri'};
  if(parts.length===3&&['arama','harf'].includes(parts[1])){const q=parts[1]==='arama'?parts[2].replace(/-/g,' '):'',letter=parts[1]==='harf'?parts[2]:'';return {kind:'tag-directory',q,letter,page,base:tagDirectoryPath(q,letter)};}
  if(parts.length===2){const tag=one('SELECT * FROM tags WHERE normalized=?',parts[1]);return tag?{kind:'tag',tag,page,base:tagPath(tag)}:null;}return null;
 }
 let category=null,categoryIds=null,q='',title='',base='',kind='archive';
 if(parts.length===1&&['haberler','hileler','incelemeler'].includes(parts[0])){
  title={haberler:'Haberler',hileler:'Oyun Hileleri',incelemeler:'İncelemeler'}[parts[0]];
  if(parts[0]==='hileler'){
   category=categories.find(c=>c.name==='Oyun Hileleri');
   if(!category)return null;
  }else q=parts[0]==='incelemeler'?'inceleme':'';
  base='/'+parts[0];
 }
 else if(parts[0]==='platform'&&parts.length===2){const platforms={pc:'PC',playstation:'PlayStation',xbox:'Xbox',nintendo:'Nintendo',mobil:'Mobil'};if(!platforms[parts[1]])return null;q=platforms[parts[1]];title=q+' Haberleri';base='/platform/'+parts[1];}
 else if(parts[0]==='bolum'&&parts.length===2){if(!SECTIONS[parts[1]])return null;title=SECTIONS[parts[1]].title;base=sectionPath(parts[1]);categoryIds=sectionCategoryIds(parts[1],categories);}
 else if(parts[0]==='arama'&&parts.length===2){q=parts[1].replace(/-/g,' ').slice(0,150);title='Arama: '+q;base=searchPath(q);}
 else if(parts[0]==='kategori'&&[2,4].includes(parts.length)){category=categories.find(c=>categoryPath(c)==='/kategori/'+parts[1]);if(!category)return null;if(parts.length===4){if(parts[2]!=='arama')return null;q=parts[3].replace(/-/g,' ').slice(0,150);}title=category.name+(q?' · '+q:'');base=archivePath(q,category);}
 else return null;
 return {kind,q,category,categoryIds,title,base,page,categories};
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
