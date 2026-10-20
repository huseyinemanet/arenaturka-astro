import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
const dir=mkdtempSync(join(tmpdir(),'arena-pages-'));process.env.DATA_DIR=dir;
const {savePage:savePageRaw,changePageState,pageBySlug,publishedPages}=await import('../src/lib/pages.mjs');
const {one,run,db}=await import('../src/lib/db.mjs');
const {aboutContent}=await import('../src/lib/about.mjs');
const {contentVersion}=await import('../src/lib/content-history.mjs');
const savePage=input=>savePageRaw({...input,...(input.id?{version:contentVersion('page',Number(input.id))}:{})});
const input={title:'Deneme sayfa',content:'<p>Sayfa içeriği</p>',status:'published',footer_visible:'1',menu_order:'5'};
test('imports all eight existing pages once and preserves actual about layout',()=>{
 assert.equal(publishedPages().length,8);assert.equal(pageBySlug('hakkimizda').content,aboutContent);assert.equal(pageBySlug('yorum-kurallari').footer_visible,0);
});
test('create, sanitize, order, hide and reject invalid or occupied slugs',()=>{
 const result=savePage({...input,content:'<p>Sayfa</p><script>alert(1)</script>'});assert.ok(result.id);
 let page=one('SELECT * FROM pages WHERE id=?',result.id);assert.equal(page.slug,'deneme-sayfa');assert.ok(!page.content.includes('<script'));assert.equal(publishedPages().at(-1).id,result.id);
 assert.equal(savePage(input).status,409);assert.equal(savePage({...input,slug:'admin'}).status,409);assert.equal(savePage({...input,slug:'baska',content:'<p></p>'}).status,400);
 assert.ok(savePage({...input,id:result.id,slug:page.slug,footer_visible:'0',menu_order:'500'}).id);page=one('SELECT * FROM pages WHERE id=?',result.id);assert.equal(page.footer_visible,0);assert.equal(page.menu_order,90);
});
test('rename records redirects; trash, restore and permanent removal follow state rules',()=>{
 const page=pageBySlug('deneme-sayfa');assert.ok(savePage({...input,id:page.id,slug:'yeni-adres'}).id);
 assert.equal(one('SELECT page_id FROM page_slug_history WHERE slug=?','deneme-sayfa').page_id,page.id);
 assert.equal(savePage({...input,slug:'deneme-sayfa'}).status,409);
 assert.equal(changePageState(page.id,'delete-page').status,409);
 changePageState(page.id,'trash-page');assert.equal(pageBySlug('yeni-adres'),undefined);assert.ok(!publishedPages().some(p=>p.id===page.id));
 changePageState(page.id,'restore-page');assert.equal(pageBySlug('yeni-adres').status,'draft');
 changePageState(page.id,'trash-page');changePageState(page.id,'delete-page');assert.equal(one('SELECT page_id FROM page_slug_history WHERE page_id=?',page.id),undefined);
});
test('published routes, footer and sitemap follow state and escaped page titles',async()=>{
 const {resolvePublicRoute,legacyPath}=await import('../src/lib/public-routes.mjs');
 const {nativePage}=await import('../src/lib/theme.mjs');
 const {sitemapSection}=await import('../src/lib/sitemap.mjs');
 const {staticPageContent}=await import('../src/lib/static-page.mjs');
 const result=savePage({...input,slug:'footer-deneme',title:'<b>Deneme</b>',menu_order:'1'});
 assert.ok(resolvePublicRoute('/footer-deneme')?.kind==='info');
 const html=nativePage('about',[],{content:'test'});assert.ok(html.includes('&lt;b&gt;Deneme&lt;/b&gt;'));assert.ok((await sitemapSection('static').text()).includes('/footer-deneme'));
 assert.ok(staticPageContent({title:'<script>alert(1)</script>',content:'<p>safe</p>'},'test').includes('&lt;script&gt;'));
 savePage({...input,id:result.id,slug:'footer-yeni'});assert.equal(legacyPath(new URL('https://arenaturka.com/footer-deneme')),'/footer-yeni');
 changePageState(result.id,'trash-page');assert.ok(!nativePage('about',[],{content:'test'}).includes('/footer-yeni'));assert.ok(!(await sitemapSection('static').text()).includes('/footer-yeni'));assert.equal(resolvePublicRoute('/footer-yeni')?.kind,'post');
 changePageState(result.id,'delete-page');
});
test('existing reserved slug may be edited and deleting defaults does not recreate them',async()=>{
 const page=pageBySlug('gizlilik');assert.ok(savePage({...page,footer_visible:'1',menu_order:String(page.menu_order)}).id);
 run('DELETE FROM pages');await import('../src/lib/pages.mjs?restart');assert.equal(publishedPages().length,0);
 db.close();rmSync(dir,{recursive:true,force:true});
});
