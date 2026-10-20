import test from 'node:test';
import assert from 'node:assert/strict';
import {pagination} from '../src/lib/pagination.mjs';

test('Public pagination keeps canonical path links and its active page',()=>{
 const html=pagination({base:'/haberler',page:2},100,10);
 assert.match(html,/href="\/haberler\/sayfa\/3"/);
 assert.match(html,/aria-current="page" aria-label="2\. sayfa, geçerli sayfa"/);
 assert.equal(pagination({base:'/haberler',page:1},1,10),'');
});
test('Admin pagination keeps filters and escapes generated query links',()=>{
 const params=new URLSearchParams({q:'Switch 2 & oyun',kategori:'308',durum:'published'});
 const html=pagination({page:1},303,20,p=>{const query=new URLSearchParams(params);query.set('sayfa',String(p));return '?'+query;});
 assert.match(html,/aria-disabled="true" aria-label="Önceki sayfa"/);
 assert.match(html,/q=Switch\+2\+%26\+oyun&amp;kategori=308&amp;durum=published&amp;sayfa=2/);
 assert.match(html,/sayfa=16/);
 assert.doesNotMatch(html,/\/sayfa\//);
});
