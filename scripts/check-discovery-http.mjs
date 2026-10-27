// Run against an isolated runtime seeded with the documented local fixture.
import assert from 'node:assert/strict';
import {parseDocument} from 'htmlparser2';
import {findAll,textContent} from 'domutils';
const base=process.argv[2];if(!base||!/^http:\/\/127\.0\.0\.1:\d+$/.test(base))throw new Error('An isolated loopback runtime is required');
const results=[];
for(const path of ['/','/haberler','/haberler/sayfa/2','/yerel-test-50','/yerel-test-50/yorumlar/sayfa/2','/kategori/minecraft','/profil/fixture','/arama/test','/missing-geo-fixture']){
 const r=await fetch(base+path),html=await r.text(),nodes=findAll(n=>!!n.name,parseDocument(html).children);
 assert.equal(r.status,path==='/missing-geo-fixture'?404:200);assert.equal(nodes.filter(n=>n.name==='h1').length,1);assert.equal(nodes.filter(n=>n.name==='main').length,1);
 const canonical=nodes.find(n=>n.name==='link'&&n.attribs.rel==='canonical')?.attribs.href;assert.equal(canonical,'https://arenaturka.com'+path);
 const noindex=path.startsWith('/arama/')||r.status===404;assert.equal(r.headers.get('x-robots-tag').includes('noindex'),noindex);
 for(const node of nodes.filter(n=>n.name==='script'&&n.attribs.type==='application/ld+json'))assert(JSON.parse(textContent(node))['@graph']);
 if(path.includes('yerel-test')){assert(html.includes('Yerel SSR ve performans test icerigi.'));assert(html.includes('Yerel sayfalama testi'));}
 results.push({path,status:r.status,canonical,noindex});
}
for(const path of ['/rss.xml','/llms.txt','/robots.txt','/sitemap.xml','/sitemap-topics.xml']){
 const r=await fetch(base+path);assert.equal(r.status,200);const body=await r.text();assert(body.length>0);
 if(path==='/rss.xml'||path==='/llms.txt'){assert(r.headers.get('etag'));assert.equal((await fetch(base+path,{headers:{'if-none-match':r.headers.get('etag')}})).status,304);}
 results.push({path,status:r.status,bytes:Buffer.byteLength(body)});
}
assert.equal((await fetch(base+'/indexnow-key.txt')).status,404);
assert.equal((await fetch(base+'/yerel-test-50/yorumlar/sayfa/3')).status,404);
console.log(JSON.stringify(results,null,2));
