import test from 'node:test';
import assert from 'node:assert/strict';
import {createSearchConsoleService,searchDates} from '../src/lib/search-console.mjs';
test('periods use Pacific calendar with non-overlapping equal previous interval',()=>{
 assert.deepEqual(searchDates(7,new Date('2026-11-01T02:00:00Z')),{current:{startDate:'2026-10-22',endDate:'2026-10-28'},previous:{startDate:'2026-10-15',endDate:'2026-10-21'}});
 assert.throws(()=>searchDates(3),/period/);
});
test('reports query independent totals, final data and share cached concurrent requests',async()=>{
 const calls=[];const service=createSearchConsoleService({now:()=>Date.parse('2026-11-01T12:00:00Z'),client:{request:async r=>{calls.push(r);return {data:{rows:[{keys:[],clicks:7,impressions:453,ctr:7/453,position:30}]}};}}});
 const [a,b]=await Promise.all([service.report(28),service.report(28)]);assert.equal(a,b);assert.equal(calls.length,7);assert.equal(calls[0].data.dimensions,undefined);assert.equal(calls[0].data.dataState,'final');assert.equal(a.total.clicks,7);
 await service.report(28);assert.equal(calls.length,7);
});
test('visible page filters are exact escaped canonical URLs; absent data stays absent',async()=>{
 let request;const service=createSearchConsoleService({client:{request:async r=>{request=r;return {data:{}};}}});
 const result=await service.pages(['https://arenaturka.com/a+b']);assert.deepEqual(result.rows,[]);
 const expression=request.data.dimensionFilterGroups[0].filters[0].expression;assert(new RegExp(expression).test('https://arenaturka.com/a+b'));assert(!new RegExp(expression).test('https://arenaturka.com/ab'));assert(!new RegExp(expression).test('https://arenaturka.com/a+b/extra'));
 assert.throws(()=>service.pages(['https://evil.test/']),/pages/);
});
test('errors are redacted and cached, quota differs from permission errors',async()=>{
 for(const [status,code] of [[403,'access'],[429,'quota'],[500,'unavailable']]){let calls=0;const service=createSearchConsoleService({client:{request:async()=>{calls++;throw {response:{status,data:{secret:'never expose'}}};}}});for(let i=0;i<2;i++)await assert.rejects(service.report(7),e=>e.code===code&&!e.message.includes('secret'));assert.equal(calls,1);}
});
test('large visible-page sets respect provider regex limits without dropping URLs',async()=>{
 const calls=[];const paths=Array.from({length:100},(_,i)=>'https://arenaturka.com/'+i+'a'.repeat(150));
 const service=createSearchConsoleService({client:{request:async r=>{calls.push(r);return {data:{}};}}});await service.pages(paths);
 assert(calls.length>1);const expressions=calls.map(r=>r.data.dimensionFilterGroups[0].filters[0].expression);assert(expressions.every(e=>e.length<4096));for(const path of paths)assert.equal(expressions.filter(e=>new RegExp(e).test(path)).length,1);
});
