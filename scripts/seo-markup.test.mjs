import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {parseDocument} from 'htmlparser2';
import {findAll,textContent} from 'domutils';
import {siteConfig,robotsForPage} from '../src/lib/site-config.mjs';
const dir=mkdtempSync(join(tmpdir(),'arena-seo-'));process.env.DATA_DIR=dir;
const {db,run,all,postSelect}=await import('../src/lib/db.mjs');
run("INSERT INTO members(id,login,display_name,registered_at) VALUES(1,'source','Kaynak Yazar',1)");
run("INSERT INTO categories VALUES(1,'Test','','test')");
for(let id=1;id<=30;id++)run("INSERT INTO posts(id,title,slug,content,category_id,author_id,created_at,updated_at,search_text) VALUES(?,? ,?, '<p>Özgün gövde</p>',1,1,100,101,'hile')",id,'Haber '+id,'haber-'+id);
const {nativePage,nativeRows,optimizePublicImages}=await import('../src/lib/theme.mjs');
const {structuredData}=await import('../src/lib/seo.mjs');
const {articleBreadcrumbs,articleNavigation}=await import('../src/lib/urls.mjs');
const {producerAttributes}=await import('../src/lib/producer-attributes.ts');
const {submenuFor}=await import('../src/lib/native-page-data.ts');
const {legacyPath}=await import('../src/lib/public-routes.mjs');
const {GET}=await import('../src/pages/tema-servis/native-news.ts');
const nodes=html=>findAll(n=>n.type==='tag',parseDocument(html).children);
const posts=all(postSelect+' ORDER BY p.id DESC');
test('Staging and unspecified environments stay noindex; production requires the correct HTTPS origin',()=>{
 for(const env of [{},{SITE_ENV:'staging',PUBLIC_SITE_URL:'https://arenaturka.com'},{PUBLIC_SITE_URL:'https://arenaturka.com'}])assert.equal(siteConfig(env).indexable,false);
 assert.equal(siteConfig({SITE_ENV:'production'}).origin,'https://arenaturka.com');
 assert.equal(siteConfig({}).origin,'https://arenaturka.com');
 assert.throws(()=>siteConfig({SITE_ENV:'production',PUBLIC_SITE_URL:'http://arenaturka.com'}));
 assert.throws(()=>siteConfig({PUBLIC_SITE_URL:'https://arenaturka.com/other'}));
 assert.equal(siteConfig({SITE_ENV:'production',PUBLIC_SITE_URL:'https://arenaturka.com'}).robots,'index,follow,max-image-preview:large');
});
test('Production robots agree for search, preview, errors and private routes',()=>{
 const production=siteConfig({SITE_ENV:'production',PUBLIC_SITE_URL:'https://arenaturka.com'});
 for(const path of ['/arama/minecraft','/konu-etiketleri/arama/minecraft','/kategori/test/arama/a','/admin/giris','/api/manage','/tema-servis/native-news'])assert(robotsForPage(path,200,false,production).includes('noindex'));
 assert(robotsForPage('/haber',200,true,production).includes('noindex'));
 assert(robotsForPage('/haber',404,false,production).includes('noindex'));
 assert(robotsForPage('/haberler/sayfa/2',200,false,production).startsWith('index,'));
});
test('Home has one content tree, semantic cards/dates, unique IDs and an HTML pagination fallback',()=>{
 const html=nativePage('home',posts.slice(5,15),{featured:posts.slice(0,5),more:true}),n=nodes(html);
 assert.equal(n.filter(n=>n.name==='main').length,1);assert.equal(n.filter(n=>n.name==='h1').length,1);
 assert.equal(n.filter(n=>n.attribs.class?.includes('arena-native-news')).length,1);
 assert.equal(n.filter(n=>n.name==='time').length,10);
 const button=n.find(n=>n.name==='button'&&n.attribs.class?.includes('arena-load-more'));assert(button);assert.equal(findAll(n=>['div','p'].includes(n.name),button.children).length,0);
 assert(n.some(n=>n.name==='a'&&n.attribs.href==='/haberler/sayfa/2'&&n.attribs.rel==='next'));
 assert.equal(n.filter(n=>n.name==='h2'&&/^Haber \d+$/.test(textContent(n))).length,0);
 const ids=n.filter(n=>n.attribs.id).map(n=>n.attribs.id);assert.equal(new Set(ids).size,ids.length);
 assert(!html.includes('undefined-'));assert(!html.includes('as="figure"'));
 assert(!n.some(n=>n.attribs['data-social-label']==='Facebook'||n.attribs['data-social-label']==='YouTube'));
});
test('Cover images use escaped source media descriptions while avatars remain decorative',()=>{
 run("INSERT INTO media(filename,original_url,sha256,mime,size,created_at,alt) VALUES('sample.webp','https://example.com/sample.webp','hash','image/webp',100,1,?)",'Oyundaki orman & nehir');
 const html=nativeRows([{...posts[0],cover:'/media/sample.webp'}]);
 const images=nodes(html).filter(n=>n.name==='img');
 assert.equal(images.find(n=>n.attribs['data-image-role']==='card').attribs.alt,'Oyundaki orman & nehir');
 assert.equal(images.find(n=>n.attribs.class==='member-avatar').attribs.alt,'');
});
test('Article body, title, comments and form appear once and are inside the content landmark',()=>{
 const html=nativePage('detail',[],{post:posts[0],related:posts.slice(1,4),comments:[],page:1}),n=nodes(html);
 assert.equal(n.filter(n=>n.name==='h1').length,1);
 assert.equal(n.filter(n=>n.attribs.class?.includes('native-article-body')).length,1);
 assert.equal(n.filter(n=>n.name==='form'&&n.attribs.action==='/yorum-gonder').length,1);
 assert.equal(n.filter(n=>n.name==='main').length,1);
 const main=n.find(n=>n.name==='main');assert(!findAll(n=>n.attribs?.class?.includes('native-chrome-variant'),main.children).length);
 assert(n.some(n=>n.name==='article'&&n.attribs.class==='at-capo4e'));
});
test('Home incremental rows use stable ordering, h3 semantics and responsive real images',async()=>{
 const response=GET({url:new URL('http://localhost/tema-servis/native-news?page=2&variant=mobile')}),payload=await response.json();
 const headings=nodes(payload.html).filter(n=>n.name==='h3').map(textContent);
 assert.deepEqual(headings,posts.slice(15,25).map(p=>p.title));assert.equal(payload.more,true);
 const html=optimizePublicImages(nativeRows(posts.slice(0,1)),'desktop');assert(html.includes('srcset='));assert(!html.includes('<source'));assert(!html.includes('data:image/gif'));
 assert(!payload.html.includes('role="button"'));
});
test('Structured data retains actual authors/timestamps and adds organization without a one-item home breadcrumb',()=>{
 const home=structuredData('/','ArenaTurka','Description');assert(!home.some(n=>n['@type']==='BreadcrumbList'));
 assert(home.some(n=>n['@type']==='Organization'));assert(home.some(n=>n['@type']==='WebSite'));
 const data=structuredData('/haber-30','Haber 30','Description'),article=data.find(n=>n['@type']==='BlogPosting');
 assert.equal(article.author.name,'Kaynak Yazar');assert.equal(article.datePublished,new Date(100000).toISOString());assert.equal(article.dateModified,new Date(101000).toISOString());
 assert.equal(article.publisher['@id'],data.find(n=>n['@type']==='Organization')['@id']);
 assert.equal(article['@id'],article.url);
 assert.equal(article.author['@id'],article.author.url+'#person');
 const profile=structuredData('/profil/source','Kaynak Yazar','Description').find(n=>n['@type']==='ProfilePage');
 assert.equal(profile.mainEntity['@id'],article.author['@id']);
 assert.equal(profile['@id'],profile.url);
 const website=home.find(n=>n['@type']==='WebSite'),organization=home.find(n=>n['@type']==='Organization');
 assert.equal(website.publisher['@id'],organization['@id']);
 assert.equal(website['@id'],website.url);
 assert.equal(new URL(organization.contactPoint.url).pathname,'/iletisim');
 assert(!organization.sameAs);assert(!organization.address); // Never invent identity evidence.
});
test('Article navigation follows the category across menus and structured breadcrumbs',()=>{
 const cases=[
  ['Otomobil Haberleri','otomobil-haberleri','auto','/bolum/otomobil'],
  ['Yapay Zeka','yapay-zeka','tech','/bolum/teknoloji'],
  ['Test','test','news','/haberler'],
 ];
 run("INSERT INTO categories VALUES(2,'Otomobil Haberleri','','otomobil-haberleri'),(3,'Yapay Zeka','','yapay-zeka')");
 for(const [category,slug,primary,sectionPath] of cases){
  const path='/haber-30',categoryPath='/kategori/'+slug;
  const article={...posts[0],category};
  const navigation=articleNavigation(category);
  const context={publicPath:path,articleNavigation:navigation};
  const active=key=>producerAttributes('a',{'data-nav':key},context)['aria-current'];
  assert.deepEqual(['news','auto','tech'].filter(key=>active(key)==='true'),[primary]);
  const selected=submenuFor(path,category,navigation).filter(item=>active(item.key)==='true');
  assert.deepEqual(selected.map(item=>new URL(item.href).pathname),[categoryPath]);
  const crumbs=articleBreadcrumbs(path,article.title,navigation);
  assert.deepEqual(crumbs.map(crumb=>crumb.path),['/',sectionPath,categoryPath,path]);
  const schema=structuredData(path,article.title,'Description',{post:article}).find(node=>node['@type']==='BreadcrumbList');
  assert.deepEqual(schema.itemListElement.map(item=>[item.name,new URL(item.item).pathname]),crumbs.map(crumb=>[crumb.name,crumb.path]));
 }
});
test('Legacy forum URLs resolve only published known topics and categories',()=>{
 const check=path=>legacyPath(new URL(path,'https://arenaturka.com'));
 assert.equal(check('/index.php?topic=30.20'),'/haber-30');assert.equal(check('/?topic=30.0'),'/haber-30');assert.equal(check('/index.php?board=1.0'),'/kategori/test');
 // Topic 14 comes from the archived, original forum URL map.
 assert.equal(check('/fps-artirma-ayarlari-2026/cs2-fps-artirma-ve-goruntu-ayarlari-rehberi-2026/'),'/haber-14');
 assert.equal(check('/index.php?topic=999999.0'),null);
 run("UPDATE posts SET status='draft' WHERE id=30");assert.equal(check('/index.php?topic=30.0'),null);
});
test.after(()=>{db.close();rmSync(dir,{recursive:true,force:true});});

test('JSON-LD exposes a string context for Safari and retains all schema nodes in its graph',async()=>{
 const {structuredDataDocument}=await import('../src/lib/seo.mjs');
 for(const path of ['/','/giris','/parolami-unuttum','/haber-30']){
  const value=JSON.parse(JSON.stringify(structuredDataDocument(path,'Page title','Description')));
  assert.equal(value['@context'].toLowerCase(),'https://schema.org');
  assert(value['@graph'].some(node=>node['@type']==='Organization'));
  assert.deepEqual(value['@graph'],structuredData(path,'Page title','Description'));
 }
});
