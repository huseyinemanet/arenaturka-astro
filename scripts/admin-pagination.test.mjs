import test from 'node:test';
import assert from 'node:assert/strict';
import {adminPage,adminListUrl} from '../src/lib/admin-pagination.mjs';
test('Admin paging clamps malformed, fractional and out of range requests',()=>{
 assert.equal(adminPage('9999',108,20),6);assert.equal(adminPage('-2',108,20),1);assert.equal(adminPage('no',108,20),1);assert.equal(adminPage('2.5',108,20),2);assert.equal(adminPage(3,0,20),1);
});
test('Page and tab links retain filters and clear transient success flags',()=>{
 const search='q=oyun+rehberi&kategori=4&durum=published&sayfa=3&kaydedildi=1&yuklendi=1&silindi=2';
 const next=new URL(adminListUrl('/admin/yazilar',search,4),'https://example.test');
 assert.equal(next.searchParams.get('q'),'oyun rehberi');assert.equal(next.searchParams.get('kategori'),'4');assert.equal(next.searchParams.get('sayfa'),'4');assert.equal(next.searchParams.has('kaydedildi'),false);
 const tab=new URL(adminListUrl('/admin/yazilar',search,1,{durum:'draft'}),'https://example.test');assert.equal(tab.searchParams.has('sayfa'),false);assert.equal(tab.searchParams.get('durum'),'draft');assert.equal(tab.searchParams.get('q'),'oyun rehberi');
 assert.equal(adminListUrl('/admin/uyeler','',1),'/admin/uyeler');
});
