// Read-only verification of the canonical site or an isolated local runtime.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {parseDocument} from 'htmlparser2';
import {findAll,textContent} from 'domutils';
import {one,db,postSelect} from '../src/lib/db.mjs';
import {categoryPath} from '../src/lib/urls.mjs';
import {legacyPath} from '../src/lib/public-routes.mjs';
import legacyTopics from '../src/lib/legacy-topics.json' with {type:'json'};
const targets=process.argv.slice(2),results=[];
if(!targets.length)targets.push('https://arenaturka.com');
const post=one(postSelect+" WHERE p.status='published' ORDER BY p.created_at DESC,p.id DESC LIMIT 1");
const category=one('SELECT name FROM categories LIMIT 1'),tag=one('SELECT normalized FROM tags LIMIT 1');
for(const base of targets){
 const prod=process.env.SITE_ENV==='production',origin='https://arenaturka.com';
 const routes=['/','/haberler','/haberler/sayfa/2',categoryPath(category),'/konu-etiketleri','/konu-etiketleri/'+encodeURIComponent(tag.normalized),'/hakkimizda','/'+post.slug,'/arama/minecraft','/nonexistent-seo-test-page'],pages=[];
 for(const route of routes){
  const response=await fetch(base+route);assert.equal(response.status,route.includes('nonexistent')?404:200);
  const html=await response.text(),n=findAll(n=>!!n.name,parseDocument(html).children);
  const meta=name=>n.find(n=>n.name==='meta'&&(n.attribs.name===name||n.attribs.property===name))?.attribs.content;
  const canonical=n.find(n=>n.name==='link'&&n.attribs.rel==='canonical')?.attribs.href;
  assert.equal(canonical,origin+route);assert.equal(n.filter(n=>n.name==='h1').length,1);assert.equal(n.filter(n=>n.name==='main').length,1);
  const ids=n.filter(n=>n.attribs.id).map(n=>n.attribs.id);assert.equal(ids.length,new Set(ids).size);
  assert.equal(meta('robots').includes('noindex'),!prod||response.status===404||route.startsWith('/arama/'));
  const headerRobots=response.headers.get('x-robots-tag').replaceAll(' ','').split(',');assert.deepEqual([...new Set(headerRobots)].sort(),[...new Set(meta('robots').split(','))].sort());
  assert.equal(meta('og:site_name'),'ArenaTurka');assert(meta('og:image'));
  assert(!/https?:\/\/(?!www\.)[a-z0-9-]+\.arenaturka\.com/i.test(html),'Retired subdomain leaked');
  const document=JSON.parse(textContent(n.find(n=>n.name==='script'&&n.attribs.type==='application/ld+json')));
  assert.equal(document['@context'],'https://schema.org');
  const schema=document['@graph'];assert(Array.isArray(schema));
  if(route==='/'+post.slug){const article=schema.find(n=>n['@type']==='BlogPosting');assert.equal(article.headline,post.title);assert(article.author.name);assert(article.datePublished);assert(article.dateModified);assert(article.image.length);}
  pages.push({route,status:response.status,canonical,robots:meta('robots'),bytes:Buffer.byteLength(html),elements:n.length,articles:n.filter(n=>n.name==='article').length,times:n.filter(n=>n.name==='time').length,robotsHeader:response.headers.get('x-robots-tag'),duplicateRobotDirectives:headerRobots.length!==new Set(headerRobots).size});
 }
 const robots=await(await fetch(base+'/robots.txt')).text();assert.equal(robots.includes('Disallow: /\n'),!prod);
 const index=await(await fetch(base+'/sitemap.xml')).text();assert(index.includes('<sitemapindex'));assert(!/https?:\/\/(?!www\.)[a-z0-9-]+\.arenaturka\.com/i.test(index));
 const sitemaps=[];for(const section of ['static','boards','topics','tags']){const r=await fetch(base+'/sitemap-'+section+'.xml'),body=await r.text();assert.equal(r.status,200);assert(!/https?:\/\/(?!www\.)[a-z0-9-]+\.arenaturka\.com/i.test(body));sitemaps.push({section,urls:(body.match(/<loc>/g)||[]).length});}
 const old=Object.entries(legacyTopics).find(([,id])=>one("SELECT id FROM posts WHERE id=? AND status='published'",id));
 for(const path of [old[0]+'/', '/index.php?topic='+old[1]+'.0','/yazi/smf-topic-'+old[1]]){const r=await fetch(base+path,{redirect:'manual'});assert.equal(r.status,301);assert.equal(r.headers.get('location'),'/'+one('SELECT slug FROM posts WHERE id=?',old[1]).slug);}
 results.push({base,mode:prod?'production simulation on localhost':'live staging HTTP',pages,sitemaps,robots});
}
let mapped=0;for(const [path,id]of Object.entries(legacyTopics)){const p=one("SELECT slug FROM posts WHERE id=? AND status='published'",id);if(p){assert.equal(legacyPath(new URL(path,'https://arenaturka.com')),'/'+p.slug);mapped++;}}
const media=one("SELECT COUNT(*) total,SUM(CASE WHEN trim(alt)!='' THEN 1 ELSE 0 END) with_alt FROM media");
const report={results,legacyMappings:{total:Object.keys(legacyTopics).length,publishedVerified:mapped},media};
fs.writeFileSync(new URL('../../artifacts/medium-priority-20261019/seo-live.json',import.meta.url),JSON.stringify(report,null,2));
console.log(JSON.stringify({modes:results.map(r=>({mode:r.mode,pages:r.pages.length,sitemapURLs:r.sitemaps.reduce((s,x)=>s+x.urls,0)})),legacyMappings:report.legacyMappings,media},null,2));db.close();
