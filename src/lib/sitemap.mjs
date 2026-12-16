import {SECTIONS,sectionPath} from './sections.mjs';
import {sitemapDates} from './games/calendar.mjs';
import {db,all,one} from './db.mjs';
import {SITE} from './core.mjs';
import {categoryPath,tagPath,authorPath,postPath,isPostSlug} from './urls.mjs';
import {robotsForPage} from './site-config.mjs';
import {xml} from './discovery.mjs';
const namespace='http://www.sitemaps.org/schemas/sitemap/0.9';
const sections=['static','boards','topics','tags'];
export const SITEMAP_PAGE_SIZE=5000;
const config={indexable:true,robots:'index,follow'};
const indexable=path=>!robotsForPage(path,200,false,config).includes('noindex');
const location=path=>xml(new URL(path,SITE).href);
const response=body=>new Response('<?xml version="1.0" encoding="UTF-8"?>\n'+body,{headers:{'Content-Type':'application/xml; charset=utf-8'}});
const permanent=[...Object.keys(SECTIONS).map(sectionPath),'/','/haberler','/oyunlar','/ne-oynasam','/hileler','/incelemeler','/konu-etiketleri',...['pc','playstation','xbox','nintendo','mobil'].map(s=>'/platform/'+s)];
const authorSQL="FROM members m WHERE EXISTS(SELECT 1 FROM posts p WHERE p.author_id=m.id AND p.status='published')";
const tagSQL="FROM tags WHERE EXISTS(SELECT 1 FROM post_tags pt JOIN posts p ON p.id=pt.post_id WHERE pt.tag_id=tags.id AND p.status='published')";
function count(section){
 const fixed=section==="static"?[...permanent,...sitemapDates(db)]:permanent;
 if(section==='topics')return one("SELECT COUNT(*) n FROM posts WHERE status='published'").n;
 if(section==='boards')return one('SELECT COUNT(*) n FROM categories').n;
 if(section==='tags')return one('SELECT COUNT(*) n '+tagSQL).n;
 return fixed.length+one("SELECT COUNT(*) n FROM pages WHERE status='published'").n+one('SELECT COUNT(*) n '+authorSQL).n;
}
const mapPath=(section,page)=>'/sitemap-'+section+(page>1?'-'+page:'')+'.xml';
export function sitemapIndex(){
 return response(`<sitemapindex xmlns="${namespace}">\n`+sections.flatMap(section=>Array.from({length:Math.max(1,Math.ceil(count(section)/SITEMAP_PAGE_SIZE))},(_,i)=>`  <sitemap><loc>${location(mapPath(section,i+1))}</loc></sitemap>`)).join('\n')+'\n</sitemapindex>');
}
export function sitemapSection(value){
 const match=/^(static|boards|topics|tags)(?:-([1-9]\d*))?$/.exec(value||'');
 if(!match)return new Response('Bulunamadı',{status:404});
 const section=match[1],page=Number(match[2]||1);
 if(!Number.isSafeInteger(page)||(match[2]&&page===1)||page>Math.max(1,Math.ceil(count(section)/SITEMAP_PAGE_SIZE)))return new Response('Bulunamadı',{status:404});
 const fixed=section==="static"?[...permanent,...sitemapDates(db)]:permanent;
 const offset=(page-1)*SITEMAP_PAGE_SIZE;let entries;
 if(section==='topics')entries=all("SELECT p.slug,MAX(p.created_at,COALESCE(d.modified_at,p.updated_at)) updated FROM posts p LEFT JOIN discovery_modified d ON d.post_id=p.id WHERE p.status='published' ORDER BY p.id LIMIT ? OFFSET ?",SITEMAP_PAGE_SIZE,offset).filter(p=>isPostSlug(p.slug)).map(p=>({path:postPath(p),updated:p.updated}));
 else if(section==='boards')entries=all('SELECT name FROM categories ORDER BY id LIMIT ? OFFSET ?',SITEMAP_PAGE_SIZE,offset).map(c=>({path:categoryPath(c)}));
 else if(section==='tags')entries=all('SELECT normalized '+tagSQL+' ORDER BY id LIMIT ? OFFSET ?',SITEMAP_PAGE_SIZE,offset).map(t=>({path:tagPath(t)}));
 else{
  // Apply offsets independently to each source without materializing every member/page.
  entries=[];let skip=offset,room=SITEMAP_PAGE_SIZE;
  for(const source of [
   {n:fixed.length,load:(n,start)=>fixed.slice(start,start+n).map(path=>({path}))},
   {n:one("SELECT COUNT(*) n FROM pages WHERE status='published'").n,load:(n,start)=>all("SELECT slug FROM pages WHERE status='published' ORDER BY menu_order,id LIMIT ? OFFSET ?",n,start).map(p=>({path:'/'+encodeURIComponent(p.slug)}))},
   {n:one('SELECT COUNT(*) n '+authorSQL).n,load:(n,start)=>all('SELECT login '+authorSQL+' ORDER BY m.id LIMIT ? OFFSET ?',n,start).map(a=>({path:authorPath(a)}))}
  ]){if(skip>=source.n){skip-=source.n;continue;}const loaded=source.load(room,skip);entries.push(...loaded);room-=loaded.length;skip=0;if(!room)break;}
 }
 const unique=[...new Map(entries.filter(e=>section==='topics'||indexable(e.path)).map(e=>[e.path,e])).values()];
 return response(`<urlset xmlns="${namespace}">\n`+unique.map(e=>`  <url><loc>${location(e.path)}</loc>`+(e.updated?`<lastmod>${new Date(e.updated*1000).toISOString()}</lastmod>`:'')+'</url>').join('\n')+'\n</urlset>');
}
