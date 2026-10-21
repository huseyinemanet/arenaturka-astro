import test from 'node:test';
import assert from 'node:assert/strict';
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import SoftwareUpdates from '../src/components/SoftwareUpdates';
import {buildSoftwareUpdatePrompt,pendingUpdates} from '../src/lib/software-update-prompt.mjs';
const row={key:'npm:astro',label:'Astro',installed:'7.3.0',latest:'7.4.0',state:'warning',source:'https://registry.npmjs.org/astro/latest',checkedAt:'2026-10-19T08:00:00Z'};
test('only verified updates are included in the prompt and table',()=>{
 const rows=[row,{...row,key:'react',label:'React',state:'ok'},{...row,key:'nginx',label:'Nginx',state:'unknown'}];
 assert.equal(pendingUpdates(rows).length,1);
 const prompt=buildSoftwareUpdatePrompt(rows);
 assert.match(prompt,/Astro: 7.3.0 → 7.4.0/);
 assert.doesNotMatch(prompt,/- React:|\n- Nginx:/);
 assert.match(prompt,/2026-10-19T08:00:00Z/);
 const html=renderToStaticMarkup(createElement(SoftwareUpdates,{rows}));
 assert.match(html,/data-slot="table"/);
 assert.match(html,/AI güncelleme promptunu kopyala/);
 assert.doesNotMatch(html,/>Güncel</);
});
test('zero updates renders shadcn Empty without table or copy action',()=>{
 assert.equal(buildSoftwareUpdatePrompt([]),'');
 const html=renderToStaticMarkup(createElement(SoftwareUpdates,{rows:[]}));
 assert.match(html,/data-slot="empty"/);
 assert.match(html,/Uygulanabilir güncelleme yok/);
 assert.doesNotMatch(html,/data-slot="table"|AI güncelleme promptunu kopyala/);
});
test('unknown versions cannot produce a false all-current Empty state',()=>{
 const html=renderToStaticMarkup(createElement(SoftwareUpdates,{rows:[{...row,state:'unknown'}]}));
 assert.match(html,/Doğrulanmış güncelleme yok/);
 assert.doesNotMatch(html,/Tüm yazılımlar güncel/);
});
test('waiting updates stay out of the visible table and copy prompt',()=>{
 const waiting={...row,key:'sqlite',label:'SQLite',state:'waiting',statusLabel:'Node.js bekleniyor',reason:'Yeni LTS imajı bekleniyor.'};
 const html=renderToStaticMarkup(createElement(SoftwareUpdates,{rows:[waiting]}));
 assert.doesNotMatch(html,/Paket kanalı veya uyumluluk bekleyenler|Node.js bekleniyor|Yeni LTS imajı bekleniyor|data-slot="table"/);
 assert.match(html,/Uygulanabilir güncelleme yok/);
 assert.doesNotMatch(html,/Tüm yazılımlar güncel|AI güncelleme promptunu kopyala|Güncelleme var/);
 assert.equal(buildSoftwareUpdatePrompt([waiting]),'');
 const prompt=buildSoftwareUpdatePrompt([{...row,targetVersion:'7.4.1'},waiting]);
 assert.match(prompt,/7.3.0 → 7.4.1/);assert.doesNotMatch(prompt,/- SQLite:/);
});
