import test from 'node:test';
import assert from 'node:assert/strict';
import {metaDescription} from '../src/lib/meta-description.mjs';
test('search summaries retain short text and truncate long Unicode text at a word boundary',()=>{
 assert.equal(metaDescription('  Türkçe\n açıklama  '),'Türkçe açıklama');
 const excerpt='Taylor Sheridan’ın Yellowstone dizisinin beşinci ve son sezonu Pluto TV’de ücretsiz izlenebiliyor; ancak bölümler dizi başı değil, reklamlı maraton kuşağında yayınlanıyor.';
 const summary=metaDescription(excerpt);
 assert.ok(Array.from(summary).length<=155);
 assert.ok(summary.endsWith('…'));
 assert.ok(excerpt.startsWith(summary.slice(0,-1)));
 assert.equal(metaDescription(null),'');
 assert.equal(metaDescription('🎮'.repeat(160)), '🎮'.repeat(154)+'…');
});
