import test from 'node:test';
import assert from 'node:assert/strict';
import {SECTIONS,sectionPath,sectionCategoryIds,sectionOf} from '../src/lib/sections.mjs';
test('section maps category names to ids',()=>{
 const cats=[{id:1,name:'Oyun Haberleri'},{id:2,name:'Yapay Zeka'},{id:3,name:'Elektrikli Araçlar'}];
 assert.deepEqual(sectionCategoryIds('teknoloji',cats),[2]);
 assert.deepEqual(sectionCategoryIds('otomobil',cats),[3]);
 assert.deepEqual(sectionCategoryIds('yok',cats),[]);
 assert.equal(sectionPath('teknoloji'),'/bolum/teknoloji');
 assert.ok(SECTIONS.teknoloji.title);
});
test('sub menu context: sections, game pages, general pages',()=>{
 assert.equal(sectionOf('/bolum/teknoloji'),'teknoloji');
 assert.equal(sectionOf('/yazi/x','Yapay Zeka'),'teknoloji');
 assert.equal(sectionOf('/yazi/x','Oyun Haberleri'),'oyun');
 assert.equal(sectionOf('/platform/pc'),'oyun');
 assert.equal(sectionOf('/hileler'),'oyun');
 assert.equal(sectionOf('/'),'genel');
 assert.equal(sectionOf('/haberler'),'genel');
 assert.equal(sectionOf(undefined),'oyun');
});
