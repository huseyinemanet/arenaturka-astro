import {icon} from '../src/lib/icons.mjs';
import {renderArticleTables} from '../src/lib/article-tables';
import {renderArticleCode} from '../src/lib/article-code';
import {enhanceControls} from '../src/lib/ui-controls';
import test,{after} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {parseDocument} from 'htmlparser2';
import {findAll,textContent} from 'domutils';
import {createHash} from 'node:crypto';
import {astroRenderer} from './helpers/render-astro.mjs';
const dir=mkdtempSync(join(tmpdir(),'arena-native-page-'));process.env.DATA_DIR=dir;
const {db,run,all,postSelect}=await import('../src/lib/db.mjs');
const {nativePage,nativeRows,nativeComments,optimizePublicImages,escape,avatarURL}=await import('../src/lib/theme.mjs');
const {nativeImageAttributes}=await import('../src/lib/native-images');
const {optimizeImages}=await import('../src/lib/images.mjs');
const renderer=await astroRenderer();
after(async()=>{await renderer.close();db.close();rmSync(dir,{recursive:true,force:true});});
run("INSERT INTO members(id,login,display_name,email,registered_at) VALUES(1,'örnek','İzmir & İstanbul','fixture@example.test',1)");
run("INSERT INTO categories(id,name,description,slug) VALUES(1,'Oyun & teknoloji','','oyun')");
for(let id=1;id<=8;id++)run("INSERT INTO posts(id,title,slug,content,excerpt,category_id,author_id,created_at,updated_at,search_text) VALUES(?,?,?,?,?,1,1,1700000000,1700000000,'oyun hile')",id,'Türkçe <başlık> & "alıntı" '+id,'fixture-'+id,'<h3>İçerik &amp; tablo</h3><p>Türkçe içerik.</p>','Açıklama & ayrıntılar');
const posts=all(postSelect+' ORDER BY p.id');
const normalize=(html,discovery=false)=>{
 // The decorative crack has intentionally lost its legacy spoken label.
 html=enhanceControls(html).replace(/alt="Crack"/g,'alt=""');
 const visit=(n,searchShell=false)=>{
  // The sub menu now follows the page section (covered by its own test); skip its items here.
  if((n.children||[]).some(child=>/^(platform|sub)-/.test(child.attribs?.['data-nav']||'')))return null;
  if(n.name==='script'&&n.attribs?.src?.includes('/HeaderSearch.astro?astro&type=script'))return null;
  // The mobile disclosure is intentional; its unchanged search form is compared below.
  if((n.attribs?.class||'').split(' ').includes('header-search-shell'))return visit(n.children.find(child=>child.name==='form'),true);
  // Discovery areas have a new design; compare the unchanged article shell below.
  if(discovery&&(n.attribs?.class||'').split(' ').some(c=>['at-htyw','at-18g74zb','article-recommendations','article-next','article-share'].includes(c)))return null;
  // Reporting moved from the legacy inline form into a separately verified menu/dialog.
  if(discovery&&(n.attribs?.class||'').split(' ').some(c=>['comment-report','comment-actions'].includes(c)))return null;
  if(discovery&&n.attribs?.['aria-label']==='İçerik yolu')return null;
  if(n.type==='text')return n.data.trim()?['text',n.data]:null;
  if(n.type==='comment')return n.data.trim()?['comment',n.data]:null;
  const attributes=Object.fromEntries(Object.entries(n.attribs||{}).sort(([a],[b])=>a.localeCompare(b)));
  if(discovery&&attributes['data-nav']==='news')attributes.class=attributes.class.replace('at-v-1xd71ci','at-v-l55kpu');
  if(searchShell&&attributes.class){attributes.class=attributes.class.split(' ').filter(c=>!c.startsWith('astro-')).join(' ');if(!attributes.class)delete attributes.class;}
  return [n.name||n.type,attributes,(n.children||[]).map(child=>visit(child,searchShell)).filter(Boolean)];
 };
 return visit(parseDocument(html.replace(/(name="token" value=")[^"]+/g,'$1TOKEN')));
};
const hosts=(html,member)=>html.replace(/(<nav class="latest-news"[^>]*>[\s\S]*?)(<\/nav>)/g,(_,content,end)=>content+(member?'<span data-header-member-menu class="member-menu-slot"><a class="member-entry" href="/hesabim"><img class="member-entry-avatar" src="'+escape(avatarURL(member.member_id,true))+'" width="20" height="20" alt=""/><span class="member-entry-name">'+escape(member.display_name)+'</span></a></span>':'<a class="member-entry" href="/giris?sonraki=%2F">'+icon('users',{size:16})+'Giriş yap</a>')+end);
async function compare(page,rows,options={},member=null){
 const actual=await renderer.render('src/components/native/NativePage.astro',{page,posts:rows,options},{},{locals:{member}});
 assert.doesNotMatch(actual,/alt="Crack"/,'Decorative chrome must not be announced');
 const legacy=hosts(nativePage(page,rows,options),member);
 const expected=page==='detail'?renderArticleCode(renderArticleTables(legacy)):legacy;
 assert.equal(createHash('sha256').update(JSON.stringify(normalize(actual,page==='detail'))).digest('hex'),createHash('sha256').update(JSON.stringify(normalize(expected,page==='detail'))).digest('hex'),page+' '+JSON.stringify({featured:options.featured?.length,rows:rows.length,member:!!member}));
 const islands=[...actual.matchAll(/<astro-island\b[^>]*>/g)].map(match=>match[0]);
 if(page==='detail'){
  assert.equal(islands.length,1+(member?(options.comments||[]).length:0),'Only the related carousel and signed-in comment menus hydrate');
  if(member){assert.equal((actual.match(/aria-label="Yorum işlemleri"/g)||[]).length,(options.comments||[]).length);assert(!actual.includes('class="comment-report"'));}
  const carousel=islands.find(island=>island.includes('RelatedCarousel'));assert(carousel);
  assert.match(carousel,/client="visible"/);
  assert(islands.filter(island=>island!==carousel).every(island=>island.includes('CommentReport')&&island.includes('client="load"')));
 }else assert.equal(islands.length,0,'Presentation components are server rendered');
}

test('Native home, archive, empty and about frames preserve the legacy DOM',async()=>{
 await compare('home',posts.slice(5),{featured:posts.slice(0,5),more:true});
 await compare('home',posts.slice(0,3),{title:'Arama: İzmir & İstanbul',prefix:'<p>Önek &amp; içerik</p>',pagination:'<nav aria-label="Sayfalar"><a href="/haberler/sayfa/2">2</a></nav>'});
 await compare('home',[],{title:'Boş',content:'<p>Sonuç yok.</p>'});
 await compare('about',[],{content:'<article class="static-page"><h1>Hakkımızda</h1><p>İçerik &amp; anlam.</p><img src="/tema/assets/6bdcba94dbe4f7df.png" alt="Görsel"/></article>'});
});

test('Article chrome renders its current section, category and breadcrumb links',async()=>{
 run("INSERT INTO categories VALUES(2,'Otomobil Haberleri','','otomobil-haberleri'),(3,'Yapay Zeka','','yapay-zeka')");
 for(const [category,key,sectionPath,categoryPath] of [
  ['Otomobil Haberleri','auto','/bolum/otomobil','/kategori/otomobil-haberleri'],
  ['Yapay Zeka','tech','/bolum/teknoloji','/kategori/yapay-zeka'],
  [posts[0].category,'news','/haberler','/kategori/oyun-teknoloji'],
 ]){
  const post={...posts[0],category},publicPath='/'+post.slug;
  const html=await renderer.render('src/components/native/NativePage.astro',{page:'detail',options:{post,comments:[],page:1}},{},{locals:{publicPath}});
  const nodes=parseDocument(html).children;
  const active=findAll(n=>n.name==='a'&&n.attribs['aria-current']==='true',nodes);
  const top=active.filter(n=>n.attribs.class.includes('site-nav-item'));
  const submenu=active.filter(n=>n.attribs.class.includes('site-platform-item'));
  assert.deepEqual(top.map(n=>n.attribs['data-nav']),[key,key,key]);
  assert(submenu.length>0);
  assert(submenu.every(n=>new URL(n.attribs.href,'https://arenaturka.com').pathname===categoryPath));
  const [breadcrumb]=findAll(n=>n.name==='nav'&&n.attribs['aria-label']==='İçerik yolu',nodes);
  assert.deepEqual(findAll(n=>n.name==='a',[breadcrumb]).map(n=>n.attribs.href),['/',sectionPath,categoryPath]);
  assert.equal(textContent(findAll(n=>n.name==='li'&&n.attribs['aria-current']==='page',[breadcrumb])[0]).trim(),post.title);
 }
});

test('Native member hosts, article scaffolding, rich content and comments preserve semantics',async()=>{
 const member={member_id:1,display_name:'İzmir & İstanbul',email:'fixture@example.test',csrf:'csrf'};
 const comments=[{id:1,author_id:1,author_name:'İzmir & İstanbul',origin:'source',content:'<p>Merhaba :) <code>:)</code></p>',created_at:1700000000},{id:-2,author_id:null,author_name:'Ziyaretçi <örnek>',origin:'guest',content:'<p>İkinci yorum.</p><img src="/tema/assets/6bdcba94dbe4f7df.png" alt="Görsel"/>',created_at:1700000001}];
 const post={...posts[0],comment_count:32};
 for(const current of [null,member])await compare('detail',[],{post,related:posts.slice(1,4),comments,page:1,member:current},current);
 await compare('detail',[],{post,related:posts.slice(1,4),comments:[],page:2});
});

test('Signed-in comment forms omit identity fields while guest forms still require them',async()=>{
 const {findAll}=await import('domutils');
 const post={...posts[0],comment_count:0};
 const member={member_id:1,display_name:'İzmir & İstanbul',email:'fixture@example.test',csrf:'csrf'};
 for(const current of [null,member]){
  const html=await renderer.render('src/components/native/CommentForm.astro',{post,member:current});
  const fields=findAll(n=>['input','textarea'].includes(n.name),parseDocument(html).children);
  assert.equal(fields.some(n=>n.attribs.name==='name'),!current);
  assert.equal(fields.some(n=>n.attribs.name==='email'),!current);
  assert.equal(fields.filter(n=>n.attribs.name==='comment'&&'required' in n.attribs).length,1);
  if(current)assert(!html.includes(current.email),'Member email is not rendered into the form');
 }
});

test('Astro comment form renders Turnstile only when both credentials are configured',async()=>{
 const oldSite=process.env.CF_TURNSTILE_SITE_KEY,oldSecret=process.env.CF_TURNSTILE_SECRET_KEY;
 try{
  delete process.env.CF_TURNSTILE_SITE_KEY;delete process.env.CF_TURNSTILE_SECRET_KEY;
  let html=await renderer.render('src/components/native/CommentForm.astro',{post:{...posts[0],comment_count:0},member:null});
  assert(!html.includes('data-turnstile-sitekey'));assert(!html.includes('data-turnstile'));
  process.env.CF_TURNSTILE_SITE_KEY='public-site-key';
  html=await renderer.render('src/components/native/CommentForm.astro',{post:{...posts[0],comment_count:0},member:null});
  assert(!html.includes('data-turnstile-sitekey'));assert(!html.includes('data-turnstile'));
  process.env.CF_TURNSTILE_SECRET_KEY='private-secret-fixture';
  html=await renderer.render('src/components/native/CommentForm.astro',{post:{...posts[0],comment_count:0},member:null});
  assert(html.includes('data-turnstile-sitekey=\"public-site-key\"'));assert(html.includes('data-turnstile'));assert(!html.includes('private-secret-fixture'));
 }finally{
  if(oldSite===undefined)delete process.env.CF_TURNSTILE_SITE_KEY;else process.env.CF_TURNSTILE_SITE_KEY=oldSite;
  if(oldSecret===undefined)delete process.env.CF_TURNSTILE_SECRET_KEY;else process.env.CF_TURNSTILE_SECRET_KEY=oldSecret;
 }
});

test('Native comment forms preserve closed, expired and login-required states',async()=>{
 const post={...posts[0],comment_count:0};
 for(const fields of [{comments_enabled:'0'},{comments_enabled:'1',guest_comments_enabled:'0'},{guest_comments_enabled:'1',comment_close_days:'1'}]){
  for(const [key,value]of Object.entries(fields))run('INSERT OR REPLACE INTO settings(key,value) VALUES(?,?)',key,value);
  const actual=await renderer.render('src/components/native/Comments.astro',{post,comments:[],page:1});
  assert.deepEqual(normalize(actual),normalize(nativeComments(post,[],1)));
 }
 run("INSERT OR REPLACE INTO settings(key,value) VALUES('comments_enabled','1'),('guest_comments_enabled','1'),('comment_close_days','0')");
});

test('Native cards match existing feed fragments with explicit heading and image priority',async()=>{
 for(const heading of ['h2','h3'])for(const post of [posts[0],{...posts[1],cover:'https://res.cloudinary.com/dr0lghkx2/image/upload/v1/a.jpg'}]){
  const actual=await renderer.render('src/components/native/PostCard.astro',{post,heading});
  assert.deepEqual(normalize(actual),normalize(optimizePublicImages(nativeRows([post],'desktop',heading),'desktop')));
 }
});

test('Native image attributes preserve optimizer output across roles, sources and priorities',()=>{
 for(const marker of ['', '1']){const attributes={src:'/tema/assets/6bdcba94dbe4f7df.png','data-optimized-image':marker};assert.equal(nativeImageAttributes(attributes,true),attributes,'Already optimized images must remain untouched');}
 for(const role of ['card','feature','feature-small','sidebar','hero','content'])for(const src of ['/tema/assets/6bdcba94dbe4f7df.png','https://res.cloudinary.com/dr0lghkx2/image/upload/v1/a.jpg','https://example.test/plain.jpg'])for(const priority of [false,true]){
  const attrs={src,'data-image-role':role,alt:'Türkçe & içerik',width:'640',loading:'lazy'};
  const expected=parseDocument(optimizeImages('<img '+Object.entries(attrs).map(([k,v])=>k+'="'+escape(v)+'"').join(' ')+'>',{variant:'shared',priority})).children[0].attribs;
  assert.deepEqual(nativeImageAttributes(attrs,priority),expected);
 }
});

test('First optimizable image priority follows document order across featured cards and rows',async()=>{
 const variants=posts.map((p,i)=>({...p,cover:i===0?'https://example.test/first.jpg':p.cover}));
 await compare('home',variants.slice(5),{featured:variants.slice(0,5),more:true});
 await compare('home',variants.slice(0,3),{title:'Liste'});
 await compare('home',posts.slice(0,3),{title:'Liste',prefix:'<img src="/tema/assets/6bdcba94dbe4f7df.png" alt="Önek"/>'});
});

test('Native article captions, media metadata, trailing tags and rich HTML match legacy output',async()=>{
 const filename='a'.repeat(24)+'.jpg';
 run("INSERT INTO media(filename,sha256,mime,size,created_at,alt,caption,cloudinary_url) VALUES(?,?,'image/jpeg',100,1,?,?,?)",filename,'caption-fixture','Alt <örnek> & açıklama','Başlık <örnek> & açıklama','https://res.cloudinary.com/dr0lghkx2/image/upload/v1/a.jpg');
 run("INSERT INTO tags(id,name,normalized,letter,source_usage_count,created_at) VALUES(1,'Oyun','oyun','O',1,1)");run('INSERT INTO post_tags(post_id,tag_id) VALUES(1,1)');
 const post={...posts[0],cover:'/media/'+filename,content:'<h3>Türkçe &amp; başlık</h3><table><tbody><tr><td>İçerik</td></tr></tbody></table><pre><code>&lt;h1&gt; örneği</code></pre><p><a href="https://example.test/video">Video</a></p><p>#Oyun</p>'};
 await compare('detail',[],{post,related:posts.slice(1,4),comments:[],page:1});
});

test('Category cards and chrome ID/control references remain equivalent',async()=>{
 const categories=[{id:1,name:'Oyun & teknoloji',slug:'oyun',description:'',count:8,cover:null}];
 const directory=await renderer.render('src/components/native/CategoryDirectory.astro',{categories});
 const actual=await renderer.render('src/components/native/NativePage.astro',{page:'home',options:{title:'Oyunlar ve kategoriler'}},{rows:directory});
 const content='<div class="native-category-directory"><a href="/kategori/oyun-teknoloji"><img src="/tema/assets/6bdcba94dbe4f7df.png" alt="" loading="lazy"/><span>Oyun &amp; teknoloji<small>8 haber</small></span></a></div>';
 assert.deepEqual(normalize(actual),normalize(hosts(nativePage('home',[],{title:'Oyunlar ve kategoriler',content}))));
 const {findAll}=await import('domutils'),doc=parseDocument(actual);
 const ids=findAll(n=>!!n.attribs?.id,doc.children).map(n=>n.attribs.id);
 assert.equal(new Set(ids).size,ids.length);
 const controls=findAll(n=>n.attribs?.role==='combobox',doc.children);
 assert.equal(controls.length,3);
 const disclosures=findAll(n=>n.name==='details'&&(n.attribs.class||'').split(' ').includes('mobile-search-disclosure'),doc.children);
 assert.equal(disclosures.length,1,'Only mobile search uses a disclosure');
 assert(findAll(n=>n.name==='script'&&n.attribs?.src?.includes('/HeaderSearch.astro?astro&type=script'),doc.children).length>0,'Search disclosure ships its focus and close behavior');
 assert.equal(findAll(n=>n.name==='summary'&&n.attribs['aria-label']==='Aramayı aç',disclosures).length,1);
 const mobileForms=findAll(n=>n.name==='form',disclosures);
 assert.equal(mobileForms.length,1);
 assert.equal(mobileForms[0].attribs.action,'/arama');
 assert.equal(findAll(n=>n.name==='input'&&n.attribs.name==='q'&&n.attribs.autocomplete==='off',mobileForms).length,1);
 for(const control of controls)assert(ids.includes(control.attribs['aria-controls']));
 assert.equal(findAll(n=>n.name==='main',doc.children).length,1);
});

test('Native login keeps configured, unavailable, redirected and signed-in form contracts',async()=>{
 const previous={id:process.env.GOOGLE_OAUTH_CLIENT_ID,secret:process.env.GOOGLE_OAUTH_CLIENT_SECRET};
 const {findAll,textContent}=await import('domutils');
 const props={error:'fixture',messages:{fixture:'Türkçe <mesaj> & açıklama'},next:'/fixture-1#yorumlar',googleHref:'/auth/google',externalLogin:false};
 try{
  for(const configured of [false,true])for(const externalLogin of [false,true]){
   process.env.GOOGLE_OAUTH_CLIENT_ID=configured?'fixture':'';process.env.GOOGLE_OAUTH_CLIENT_SECRET=configured?'fixture':'';
   const googleHref=externalLogin?'https://arenaturka.com/index.php?action=googleoauth;sa=start':'/auth/google';
   const html=await renderer.render('src/components/native/MemberLogin.astro',{...props,googleHref,externalLogin});
   const doc=parseDocument(html),links=findAll(n=>n.name==='a'&&n.attribs.class?.includes('google-signin'),doc.children);
   assert.equal(links.length,configured?1:0);
   assert(textContent(doc).includes(props.messages.fixture));
   if(configured){assert.equal(links[0].attribs.href,googleHref+(externalLogin?'':'?sonraki='+encodeURIComponent(props.next)));assert.equal(links[0].attribs['aria-describedby'],externalLogin?'member-login-redirect':undefined);}
  }
  const member={display_name:'Örnek <üye> & isim',csrf:'<csrf>&"'};
  const html=await renderer.render('src/components/native/MemberLogin.astro',{...props,member});
  const doc=parseDocument(html),forms=findAll(n=>n.name==='form',doc.children),inputs=findAll(n=>n.name==='input',doc.children);
  assert.equal(forms.length,1);assert.deepEqual(forms[0].attribs,{method:'post',action:'/auth/logout'});assert.equal(inputs[0].attribs.name,'csrf');assert.equal(inputs[0].attribs.value,member.csrf);assert(textContent(doc).includes(member.display_name));
 }finally{
  for(const [key,value]of [['GOOGLE_OAUTH_CLIENT_ID',previous.id],['GOOGLE_OAUTH_CLIENT_SECRET',previous.secret]]){if(value===undefined)delete process.env[key];else process.env[key]=value;}
 }
});


test('Payment marks appear only inside the partnership page without a status banner',async()=>{
 const {findAll,textContent}=await import('domutils');
 const footer=await renderer.render('src/components/native/NativePage.astro',{page:'home',posts:[],options:{title:'Ana sayfa'}});
 assert.doesNotMatch(footer,/payment-marks|iyzico-payment-band/);
 assert.match(readFileSync(new URL('../src/components/PartnershipApplication.astro',import.meta.url),'utf8'),/<PartnershipFAQ client:load\/>[\s\S]*?<PaymentMarks\/>/);
 const html=await renderer.render('src/components/PaymentMarks.astro',{});
 const doc=parseDocument(html),marks=findAll(n=>(n.attribs?.class||'').split(' ').includes('payment-marks'),doc.children);
 assert.equal(marks.length,1);
 const images=findAll(n=>n.name==='img',marks);
 assert.equal(images.length,1);assert.equal(images[0].attribs.src,'/payments/iyzico-payment-band.svg');
 assert.match(images[0].attribs.alt,/iyzico ile Öde.*Mastercard.*Visa/);
 assert.equal(textContent(marks[0]).trim(),'');
 assert.equal(findAll(n=>['a','button','form'].includes(n.name),marks).length,0);
});

test('Discovery sidebar makes the legacy talking payload invisible',async()=>{
 const sidebar={heading:'Keşfet',related:[],latest:[]};
 const options={post:posts[0],related:posts.slice(1,4),comments:[],page:1,sidebar};
 const withTalking=await renderer.render('src/components/native/NativePage.astro',{page:'detail',options:{...options,talking:posts.slice(1,4)}});
 const withoutTalking=await renderer.render('src/components/native/NativePage.astro',{page:'detail',options:{...options,talking:[]}});
 assert.deepEqual(normalize(withTalking,true),normalize(withoutTalking,true));
});

test('General pages show the mixed sub menu while game pages keep platforms',async()=>{
 run("INSERT OR IGNORE INTO categories(name,slug,description) VALUES('Donanım','donanim',''),('Yapay Zeka','yapay-zeka','')");
 const labels=html=>[...html.matchAll(/data-nav="(?:platform|sub)-[^"]*"[^>]*>[\s\S]*?<p[^>]*>([^<]*)<\/p>/g)].map(m=>m[1]);
 const general=await renderer.render('src/components/native/NativePage.astro',{page:'home',options:{title:'Ana sayfa'}},{},{request:new Request('http://localhost/')});
 assert.ok(labels(general).includes('Donanım')&&labels(general).includes('Yapay Zeka'),labels(general).join());
 assert.ok(!labels(general).includes('PlayStation'));
 const game=await renderer.render('src/components/native/NativePage.astro',{page:'home',options:{title:'Ana sayfa'}},{},{request:new Request('http://localhost/platform/pc')});
 assert.ok(labels(game).includes('PlayStation'));
});
