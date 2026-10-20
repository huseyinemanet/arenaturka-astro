import test from 'node:test';
import assert from 'node:assert/strict';
import {errorFixPrompt} from '../src/lib/error-fix-prompt.mjs';

test('fix prompt includes every supplied record and diagnostic detail, without actor or IP',()=>{
 const rows=Array.from({length:25},(_,id)=>({id,created_at:1792368000,status:500,method:'POST',url:'/api/manage',message:`Hata ${id} </textarea><script>`,stack:'Error: failure\n at handler (manage.ts:10)',request_id:`request-${id}`,actor:'private-user',ip:'192.0.2.1'}));
 const prompt=errorFixPrompt(rows,{q:'Hata',status:500});
 const data=JSON.parse(prompt.slice(prompt.indexOf('[\n')));
 assert.equal(data.length,25);
 assert.equal(data[24].istek_kimligi,'request-24');
 assert.equal(data[0].teknik_ayrintilar,rows[0].stack);
 assert.equal(data[0].mesaj,rows[0].message);
 assert.match(data[0].zaman,/Türkiye saati/);
 assert.match(prompt,/HTTP filtresi: 500/);
 assert.match(prompt,/Arama filtresi: "Hata"/);
 assert.ok(!prompt.includes('private-user'));
 assert.ok(!prompt.includes('192.0.2.1'));
 assert.equal(errorFixPrompt([]),'');
});
