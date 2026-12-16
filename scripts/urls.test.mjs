import test from 'node:test';
import assert from 'node:assert/strict';
import {archivePath,categoryPath,pagePath,searchPath,tagDirectoryPath,navKey,subNavActive} from '../src/lib/urls.mjs';
test('Public archives use descriptive paths without query strings',()=>{
 assert.equal(archivePath('hile'),'/hileler');assert.equal(archivePath('inceleme'),'/incelemeler');assert.equal(categoryPath({name:'Counter-Strike 2'}),'/kategori/counter-strike-2');assert.equal(archivePath('FPS düşüşü',{name:'Minecraft'}),'/kategori/minecraft/arama/FPS-d%C3%BC%C5%9F%C3%BC%C5%9F%C3%BC');assert.equal(pagePath('/haberler',2),'/haberler/sayfa/2');assert.equal(pagePath('/haberler',1),'/haberler');assert.equal(searchPath('a/b?c'),'/arama/a%2Fb%3Fc');assert.equal(tagDirectoryPath('minecraft'),'/konu-etiketleri/arama/minecraft');
});
test('Navigation follows the current section and never leaves Home active elsewhere',()=>{
 for(const [path,key] of [['/','home'],['/haberler/sayfa/2','news'],['/hileler','cheats'],['/incelemeler','reviews'],['/oyunlar','games'],['/oyun/grand-theft-auto-vi','games'],['/kategori/minecraft','games'],['/platform/pc','platform'],['/yazi/minecraft','news'],['/konu-etiketleri','']])assert.equal(navKey(path),key);
});

test('Posts and info pages use root URLs, with safe rebasing of stored links',async()=>{
 const {postPath,infoPath,articleRoute,internalHref,isPostSlug}=await import('../src/lib/urls.mjs');
 assert.equal(postPath({slug:'jason-duval'}),'/jason-duval');assert.equal(infoPath('hakkimizda'),'/hakkimizda');
 assert.deepEqual(articleRoute('/jason-duval/yorumlar/sayfa/2'),{slug:'jason-duval',page:2});
 for(const path of ['/hakkimizda','/admin','/kategori/minecraft','/foo/sayfa/2','/foo/yorumlar/sayfa/0','/foo/yorumlar/sayfa/10001','/%2Fadmin'])assert.equal(articleRoute(path),null);
 assert.equal(isPostSlug('yorum-kurallari'),false);
 assert.equal(internalHref('https://arenaturka.com/yazi/jason-duval?preview=1#yorumlar'),'https://arenaturka.com/jason-duval?preview=1#yorumlar');
 assert.equal(internalHref('/bilgi/hakkimizda'),'/hakkimizda');assert.equal(internalHref('/bilgi/site-haritasi'),'/sitemap.xml');
 assert.equal(internalHref('https://other.example/yazi/foo'),'https://other.example/yazi/foo');assert.equal(internalHref('//other.example/yazi/foo'),'//other.example/yazi/foo');
 assert.equal(navKey('/jason-duval'),'news');assert.equal(navKey('/hakkimizda'),'');
});
test('Calendar and archive routes highlight the games menu and calendar submenu together',()=>{
 for(const path of ['/oyun-cikis-takvimi','/oyun-cikis-takvimi/2027/ocak','/oyun-cikis-takvimi/pc']){
  assert.equal(navKey(path),'games');
  assert.equal(subNavActive('sub-calendar',path),true);
  assert.equal(subNavActive('sub-other',path),false);
 }
 for(const path of ['/oyunlar','/oyun-cikis-takvimi-haberi','/platform/pc'])assert.equal(subNavActive('sub-calendar',path),false);
});
