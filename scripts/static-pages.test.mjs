import test from 'node:test';import assert from 'node:assert/strict';import {mkdtempSync,rmSync} from 'node:fs';import {join} from 'node:path';import {tmpdir} from 'node:os';
const dir=mkdtempSync(join(tmpdir(),'arena-static-'));process.env.DATA_DIR=dir;
const {db}=await import('../src/lib/db.mjs');const {legacyPath,resolvePublicRoute}=await import('../src/lib/public-routes.mjs');
const {legacyInfoPath,internalHref,RESERVED_SLUGS}=await import('../src/lib/urls.mjs');const {sitemapSection}=await import('../src/lib/sitemap.mjs');const {structuredData}=await import('../src/lib/seo.mjs');const {nativePage}=await import('../src/lib/theme.mjs');
const mappings={'kullanim-sartlari':'kullanim-kosullari','gizlilik-politikasi':'gizlilik','cerez-politikasi':'cerez-politikasi',hakkimizda:'hakkimizda',iletisim:'iletisim',reklam:'reklam',dmca:'dmca'};
test('Every source info URL redirects directly with query preservation; unknown pages stay unknown',()=>{
 for(const [old,slug]of Object.entries(mappings))for(const prefix of ['sayfa','bilgi']){
  assert.equal(legacyInfoPath('/'+prefix+'/'+old+'/'),'/'+slug);
  assert.equal(legacyPath(new URL('https://arenaturka.com/'+prefix+'/'+old+'/?utm_source=test')),'/'+slug+'?utm_source=test');
 }
 assert.equal(legacyInfoPath('/sayfa/unknown'),null);assert.equal(legacyPath(new URL('https://arenaturka.com/sayfa/unknown')),null);
 assert.equal(internalHref('https://arenaturka.com/sayfa/iletisim/?ref=source#eposta'),'https://arenaturka.com/iletisim?ref=source#eposta');
 assert.equal(internalHref('https://example.org/sayfa/iletisim/'),'https://example.org/sayfa/iletisim/');
});
test('Restored pages are reserved, discoverable in footer/sitemap and described as WebPage',async()=>{
 const xml=await sitemapSection('static').text(),html=nativePage('about',[],{content:'<h1>Test</h1>'});
 for(const slug of ['iletisim','reklam','dmca']){
  assert.equal(resolvePublicRoute('/'+slug).kind,'info');assert(RESERVED_SLUGS.has(slug));assert(xml.includes('/'+slug+'</loc>'));assert(html.includes('https://arenaturka.com/'+slug));
  assert(structuredData('/'+slug,slug,'Description').some(s=>s['@type']==='WebPage'));
 }
 assert(!xml.includes('/sayfa/'));assert(!xml.includes('/bilgi/'));
});
test.after(()=>{db.close();rmSync(dir,{recursive:true,force:true});});
