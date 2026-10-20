import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {parseDocument} from 'htmlparser2';
import {findAll,textContent} from 'domutils';
const dir=mkdtempSync(join(tmpdir(),'arena-authors-'));
process.env.DATA_DIR=dir;
const {db,run,all,postSelect}=await import('../src/lib/db.mjs');
const {resolvePublicRoute,publicArchive,legacyPath}=await import('../src/lib/public-routes.mjs');
const {nativeRows,nativePage}=await import('../src/lib/theme.mjs');
const {structuredData}=await import('../src/lib/seo.mjs');
const {authorPath,internalHref,RESERVED_SLUGS}=await import('../src/lib/urls.mjs');
const {sitemapSection}=await import('../src/lib/sitemap.mjs');
run("INSERT INTO members(id,login,display_name,email,registered_at) VALUES(1,'Boss','Boss','private@example.com',1),(2,'Other','Other','',1),(3,'Boş Yazar','Boş Yazar','',1)");
run("INSERT INTO categories VALUES(1,'Test','','test')");
for(let id=1;id<=14;id++)run('INSERT INTO posts(id,title,slug,content,category_id,author_id,status,created_at,updated_at) VALUES(?,?,?,?,1,?,?,?,1)',id,'Yazı '+id,'post-'+id,'<p>İçerik</p>',id===14?2:1,id===13?'draft':'published',id);
const links=html=>findAll(n=>n.name==='a'&&n.attribs.rel==='author',parseDocument(html).children);
test('Author archives filter by member identity, exclude drafts and paginate without duplicates',()=>{
 const route=resolvePublicRoute('/profil/Boss');assert.equal(route.kind,'author');
 const first=publicArchive(route);assert.equal(first.total,12);
 const titles=html=>findAll(n=>n.name==='h2',parseDocument(html).children).map(textContent).filter(t=>t.startsWith('Yazı '));
 assert.deepEqual(titles(first.html),Array.from({length:10},(_,i)=>'Yazı '+(12-i)));
 const second=publicArchive(resolvePublicRoute('/profil/Boss/sayfa/2'));
 assert.deepEqual(titles(second.html),['Yazı 2','Yazı 1']);
 assert.match(first.html,/href="\/profil\/Boss\/sayfa\/2"/);
 assert.doesNotMatch(first.html,/private@example.com|Yazı 13/);
 assert.equal(publicArchive(resolvePublicRoute('/profil/Boss/sayfa/3')),null);
 assert.equal(resolvePublicRoute('/profil/missing'),null);
 assert.equal(resolvePublicRoute('/profil'),null);
 assert.equal(resolvePublicRoute('/profil/Boss/extra'),null);
 assert.equal(resolvePublicRoute('/profil/Boss/sayfa/0'),null);
 assert.match(publicArchive(resolvePublicRoute('/profil/Bo%C5%9F%20Yazar')).html,/henüz yayımlanmış/);
 assert.equal(legacyPath(new URL('https://arenaturka.com/profil/boss')),'/profil/Boss');
 assert.equal(legacyPath(new URL('https://arenaturka.com/profil/Boss/sayfa/1')),'/profil/Boss');
});
test('Author profile displays the shared topic-plus-reply rank and honors the special group',()=>{
 const route=resolvePublicRoute('/profil/Boss');let html=publicArchive(route).html;
 assert.match(html,/class="member-rank"/);assert.match(html,/>Katılımcı<\/span>/);assert.match(html,/Haberler \(12\)/);assert.match(html,/Yorumlar \(0\)/);
 run("INSERT INTO member_groups(name,kind,color,min_comments) VALUES('Kurucu','manual','#D61110',NULL)");
 run("UPDATE members SET assigned_group_id=(SELECT id FROM member_groups WHERE name='Kurucu') WHERE id=1");
 html=publicArchive(route).html;assert.match(html,/>Kurucu<\/span>/);assert.doesNotMatch(html,/>Katılımcı<\/span>/);assert.doesNotMatch(html,/private@example.com/);
 run("DELETE FROM member_groups WHERE name='Kurucu'");
});
test('Cards, loaded cards and article bylines link to the same author without nested anchors',()=>{
 const posts=all(postSelect+" WHERE p.id=1");
 for(const variant of ['desktop','tablet','mobile']){
  const html=nativeRows(posts,variant);assert.equal(links(html).length,1);assert.equal(links(html)[0].attribs.href,'/profil/Boss');
 }
 const html=nativePage('detail',[],{post:posts[0],related:[],comments:[],page:1});
 assert.equal(links(html).length,1);assert.equal(links(html)[0].attribs.href,'/profil/Boss');
 assert.equal(findAll(n=>n.name==='a'&&findAll(c=>c.name==='a',n.children).length,parseDocument(html).children).length,0);
});
test('Author metadata and sitemap reference the public profile and omit unpublished authors',async()=>{
 const profile=structuredData('/profil/Boss','Boss · Yazıları','Yazar arşivi').find(n=>n['@type']==='ProfilePage');
 assert.equal(profile.mainEntity.name,'Boss');assert.equal(profile.mainEntity.url,'https://arenaturka.com/profil/Boss');
 const post=structuredData('/post-1','Yazı 1','İçerik').find(n=>n['@type']==='BlogPosting');assert.equal(post.author.url,profile.mainEntity.url);
 const sitemap=await sitemapSection('static').text();assert.match(sitemap,/\/profil\/Boss<\/loc>/);assert.doesNotMatch(sitemap,/Bo%C5%9F/);
});
test('Profile migration preserves old links, pagination, query parameters and username history',()=>{
 assert.equal(authorPath({login:'Boss'}),'/profil/Boss');assert(RESERVED_SLUGS.has('profil'));assert(RESERVED_SLUGS.has('yazar'));
 for(const [old,target] of [
  ['/yazar/Boss','/profil/Boss'],['/yazar/boss/sayfa/2?ref=test','/profil/Boss/sayfa/2?ref=test'],
  ['/yazar/Boss?sayfa=2&ref=test','/profil/Boss/sayfa/2?ref=test'],
  ['/yazar/Bo%C5%9F%20Yazar','/profil/Bo%C5%9F%20Yazar'],
  ['/profil/boss','/profil/Boss'],['/profil/Boss/sayfa/1','/profil/Boss']
 ])assert.equal(legacyPath(new URL(old,'https://arenaturka.com')),target,old);
 assert.equal(legacyPath(new URL('https://arenaturka.com/profil/Boss')),null);
 assert.equal(resolvePublicRoute('/yazar/Boss'),null);
 assert.equal(internalHref('/yazar/Boss/sayfa/2?ref=test#bio'),'/profil/Boss/sayfa/2?ref=test#bio');
 assert.equal(internalHref('https://arenaturka.com/yazar/Boss'),'https://arenaturka.com/profil/Boss');
 assert.equal(internalHref('https://example.com/yazar/Boss'),'https://example.com/yazar/Boss');
 assert.equal(legacyPath(new URL('https://arenaturka.com/yazar/missing')),null);
 run("INSERT INTO member_login_history(member_id,login) VALUES(1,'OldBoss')");
 for(const prefix of ['yazar','profil'])assert.equal(legacyPath(new URL('https://arenaturka.com/'+prefix+'/OldBoss/sayfa/2')),'/profil/Boss/sayfa/2');
});
test.after(()=>{db.close();rmSync(dir,{recursive:true,force:true});});
