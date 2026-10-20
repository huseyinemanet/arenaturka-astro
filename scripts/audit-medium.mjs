// Read-only content/route inventory against a copied live database.
import {writeFileSync} from 'node:fs';import {parseDocument} from 'htmlparser2';import {findAll,textContent} from 'domutils';
import {all,one,db} from '../src/lib/db.mjs';import {internalHref} from '../src/lib/urls.mjs';import {legacyPath,resolvePublicRoute} from '../src/lib/public-routes.mjs';import {normalizeContent} from '../src/lib/content.mjs';
const origin='https://arenaturka.com',links=new Map(),images=new Map(),issues=[],counts={posts:0,comments:0,quotes:0,quote_headers:0,attachments:0};
const add=(map,url,source)=>{if(!map.has(url))map.set(url,[]);const refs=map.get(url);if(refs.length<4)refs.push(source);};
const raw=[];
for(const p of all("SELECT id,slug,content FROM posts WHERE status='published'")){raw.push({kind:'post',id:p.id,path:'/'+p.slug,html:p.content});counts.posts++;}
for(const c of all("SELECT c.id,c.content,p.slug FROM comments c JOIN posts p ON p.id=c.post_id WHERE c.status='approved' AND p.status='published'")){raw.push({kind:'comment',id:c.id,path:'/'+c.slug+'#yorum-'+c.id,html:c.content});counts.comments++;}
for(const row of raw){
 const source={kind:row.kind,id:row.id,path:row.path},nodes=findAll(n=>!!n.name,parseDocument(row.html).children);
 for(const n of nodes){
  if(n.name==='a'&&n.attribs.href)add(links,internalHref(n.attribs.href),source);
  if(n.name==='img'&&n.attribs.src)add(images,n.attribs.src,source);
  if(n.name==='blockquote'||n.attribs.class?.split(/\s+/).includes('quote'))counts.quotes++;
  if(n.attribs.class?.split(/\s+/).includes('quoteheader'))counts.quote_headers++;
 }
 if(row.kind==='post'){
  const tags=all('SELECT t.name FROM tags t JOIN post_tags pt ON t.id=pt.tag_id WHERE pt.post_id=?',row.id).map(t=>t.name);
  const rendered=normalizeContent(row.html,tags),out=findAll(n=>!!n.name,parseDocument(rendered).children);
  const quoteCount=ns=>ns.filter(n=>n.name==='blockquote'||n.attribs.class?.split(/\s+/).includes('quote')).length;
  if(quoteCount(nodes)!==quoteCount(out))issues.push({type:'lost_quote',...source});
 }
}
const routeFailures=[],legacyLinks=[],fragments=[],external=[],mainDomain=[],mediaMissing=[];
function routeStatus(path){
 const post=path.match(/^\/([^/]+)(?:\/yorumlar\/sayfa\/(\d+))?$/);
 if(post){let slug;try{slug=decodeURIComponent(post[1]);}catch{return 404;}const p=one("SELECT id FROM posts WHERE slug=? AND status='published'",slug);if(p)return 200;}
 const route=resolvePublicRoute(path);if(route&&route.kind!=='post')return 200;
 return ['/', '/oyunlar', '/giris','/sitemap.xml'].includes(path)||/^\/sitemap-(?:static|boards|topics|tags)\.xml$/.test(path)?200:404;
}
for(const [value,refs]of links){
 let url;try{url=new URL(value,origin);}catch{issues.push({type:'malformed_link',value,refs});continue;}
 if(!['http:','https:'].includes(url.protocol))continue;
 if(!['arenaturka.com','www.arenaturka.com'].includes(url.hostname)){external.push({url:value,refs});continue;}
 if(url.hostname!=='arenaturka.com')mainDomain.push({url:value,refs});
 const relative=new URL(url.pathname+url.search,origin),redirect=legacyPath(relative),target=redirect?new URL(redirect,origin):relative;
 if(redirect)legacyLinks.push({url:value,target:target.pathname+target.search+target.hash,refs});
 if(routeStatus(target.pathname)!==200)routeFailures.push({url:value,target:target.pathname+target.search,refs});
 const hash=target.hash||url.hash;
 if(hash){
  const id=hash.match(/^#(?:yorum-|msg)(\d+)$/);
  if(id){const comment=one("SELECT c.id,c.post_id,c.created_at,p.slug FROM comments c JOIN posts p ON p.id=c.post_id WHERE c.id=? AND c.status='approved'",Number(id[1]));
   if(comment){const rank=one("SELECT count(*) n FROM comment_entries WHERE post_id=? AND status='approved' AND (created_at<? OR (created_at=? AND id<=?))",comment.post_id,comment.created_at,comment.created_at,comment.id).n;const expected='/'+comment.slug+(rank>30?'/yorumlar/sayfa/'+Math.ceil(rank/30):'');if(target.pathname!==expected)fragments.push({url:value,actual:target.pathname,expected:expected+'#yorum-'+id[1],refs});}
   else if(!one('SELECT id FROM posts WHERE source_message_id=?',Number(id[1])))fragments.push({url:value,missing_message:true,refs});
  }
 }
}
for(const [url,refs]of images){if(url.startsWith('/media/')){const name=url.slice(7).split(/[?#]/)[0];if(!one('SELECT id FROM media WHERE filename=?',name))mediaMissing.push({url,refs});}}
const report={scope:'all published source posts and approved source comments, copied live DB',counts,unique_links:links.size,unique_images:images.size,route_failures:routeFailures,legacy_links:legacyLinks,comment_fragment_issues:fragments,main_domain_links:mainDomain,missing_media_records:mediaMissing,structure_issues:issues,external_links:external,images:[...images].map(([url,refs])=>({url,refs})),source_attachments:counts.attachments};
writeFileSync(new URL('../../artifacts/medium-priority-20261019/content-audit.json',import.meta.url),JSON.stringify(report,null,2));
console.log(JSON.stringify({counts,unique_links:links.size,unique_images:images.size,route_failures:routeFailures.length,legacy_links:legacyLinks.length,comment_fragment_issues:fragments.length,main_domain_links:mainDomain.length,missing_media_records:mediaMissing.length,structure_issues:issues.length,external_links:external.length,examples:{route_failures:routeFailures.slice(0,4),fragments:fragments.slice(0,4)}}));db.close();
