import assert from 'node:assert/strict';import {readFileSync,writeFileSync} from 'node:fs';import {parseDocument} from 'htmlparser2';import {findAll,findOne,removeElement,getInnerHTML} from 'domutils';import {plain} from '../src/lib/core.mjs';
const base=process.argv[2]||'https://arenaturka.com';
const map={'kullanim-sartlari':'kullanim-kosullari','gizlilik-politikasi':'gizlilik','cerez-politikasi':'cerez-politikasi',hakkimizda:'hakkimizda',iletisim:'iletisim',reklam:'reklam',dmca:'dmca'};
const source=JSON.parse(readFileSync(new URL('../src/lib/source-info-pages.json',import.meta.url)));const redirects=[],pages=[];
for(const [old,target]of Object.entries(map))for(const suffix of ['', '/']){
 const path='/sayfa/'+old+suffix+'?utm_source=legacy-test',r=await fetch(base+path,{redirect:'manual'});assert.equal(r.status,301,path);assert.equal(r.headers.get('location'),'/'+target+'?utm_source=legacy-test');redirects.push({path,status:r.status,target:r.headers.get('location')});
}
for(const slug of Object.values(map)){
 const r=await fetch(base+'/'+slug);assert.equal(r.status,200);const html=await r.text(),doc=parseDocument(html),nodes=findAll(n=>!!n.name,doc.children);
 assert(!r.headers.get('x-robots-tag').includes('noindex'));assert.equal(nodes.filter(n=>n.name==='h1').length,1);assert.equal(nodes.filter(n=>n.name==='main').length,1);
 assert.equal(nodes.find(n=>n.name==='link'&&n.attribs.rel==='canonical').attribs.href,base+'/'+slug);
 const row={slug,status:200,canonical:base+'/'+slug,one_h1:true,one_main:true,noindex:false};
 if(source[slug]){
  const content=findOne(n=>n.attribs?.class?.split(/\s+/).includes('static-content'),doc.children,true);assert(content);
  for(const n of findAll(n=>n.name==='h1'||n.attribs?.class==='policy-date',content.children))removeElement(n);
  assert.equal(plain(getInnerHTML(content)),plain(source[slug].content.replace(/<p class="policy-date">.*?<\/p>/,'')));row.source_text_preserved=true;
  assert(html.includes('mailto:arenaturka@gmail.com'));assert(!/\[(?:b|list|li)\]/.test(html));
 }
 for(const slug of ['iletisim','reklam','dmca'])assert(nodes.some(n=>n.name==='a'&&n.attribs.href===base+'/'+slug));
 pages.push(row);
}
const xml=await(await fetch(base+'/sitemap-static.xml')).text();for(const slug of ['iletisim','reklam','dmca'])assert(xml.includes('/'+slug+'</loc>'));
assert.equal((await fetch(base+'/sayfa/unknown-static-page')).status,404);
const report={pass:true,redirects,pages,static_sitemap_urls:(xml.match(/<loc>/g)||[]).length,unknown_legacy_404:true};
writeFileSync(new URL('../../artifacts/static-pages-20261019/live-verification.json',import.meta.url),JSON.stringify(report,null,2));console.log(JSON.stringify({pass:true,redirect_checks:redirects.length,info_pages:pages.length,source_text_checks:pages.filter(p=>p.source_text_preserved).length,static_sitemap_urls:report.static_sitemap_urls}));
