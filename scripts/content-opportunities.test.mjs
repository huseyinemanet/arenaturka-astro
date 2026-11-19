import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {detectOpportunities,canonicalPost} from '../src/lib/content-opportunities.mjs';
import {createSearchConsoleService} from '../src/lib/search-console.mjs';
const now=Date.parse('2026-11-01T12:00:00Z');
const post={id:1,title:'Oyun rehberi',slug:'oyun-rehberi',created_at:1,updated_at:1};
const metric=(key,overrides={})=>({keys:[key],clicks:10,impressions:1000,ctr:.01,position:5,...overrides});
const fixture=()=>({current:{startDate:'2026-10-01',endDate:'2026-10-28'},previous:{startDate:'2026-09-03',endDate:'2026-09-30'},limit:5000,current_page:[metric(canonicalPost(post.slug))],previous_page:[metric(canonicalPost(post.slug),{clicks:40})],current_query:[metric('yeni oyun',{impressions:200})],previous_query:[metric('yeni oyun',{impressions:100})]});
test('five explained opportunities have stable keys and bounded deterministic scores',()=>{
 const a=detectOpportunities(fixture(),[post],now);assert.deepEqual(new Set(a.map(i=>i.type)),new Set(['ctr','ranking','decline','refresh','rising']));
 assert(a.every(i=>i.score>=0&&i.score<=100&&i.reason&&i.action));assert.equal(a.find(i=>i.type==='rising').postId,null);
 const report=fixture();report.current_page[0].impressions=2000;assert.deepEqual(a.map(i=>i.key).sort(),detectOpportunities(report,[post],now).map(i=>i.key).sort());
});
test('absent prior rows never mean zero; absent current rows never mean a total loss',()=>{
 const report=fixture();report.previous_page=[];report.previous_query=[];assert(!detectOpportunities(report,[post],now).some(i=>['decline','rising'].includes(i.type)));
 report.current_page=[];assert.equal(detectOpportunities(report,[post],now).length,0);
});
test('thresholds suppress low samples, recent updates and positions beyond 15',()=>{
 const report=fixture();report.current_page=[metric(canonicalPost(post.slug),{impressions:99,clicks:1,position:16})];report.previous_page[0].clicks=19;report.current_query[0].impressions=99;
 assert.equal(detectOpportunities(report,[{...post,updated_at:now/1000}],now).length,0);
});
test('exact canonical matching never attributes another host or retired URL',()=>{
 const report=fixture();report.current_page[0].keys=['https://elsewhere.test/oyun-rehberi'];report.current_query=[];
 assert.equal(detectOpportunities(report,[post],now).length,0);
});
test('collector requests both dimensions independently for equal final periods',async()=>{
 const calls=[];const service=createSearchConsoleService({now:()=>now,client:{request:async r=>{calls.push(r.data);return {data:{rows:[]}};}}});
 const r=await service.opportunityReport();assert.equal(calls.length,4);assert(calls.every(c=>c.rowLimit===5000&&c.dataState==='final'));assert.deepEqual(calls.map(c=>c.dimensions),[['page'],['query'],['page'],['query']]);assert.equal(r.current_page.length,0);
 await service.opportunityReport();assert.equal(calls.length,4);
});
test('article detail uses exact URL filter and ranks returned queries by impressions',async()=>{
 const calls=[];const service=createSearchConsoleService({client:{request:async r=>{calls.push(r.data);return {data:r.data.dimensions?{rows:[metric('a',{impressions:10}),metric('b',{impressions:100})]}:{}};}}});
 const r=await service.article(canonicalPost(post.slug));assert.equal(r.total,null);assert.equal(r.previousTotal,null);assert.equal(r.queries[0].keys[0],'b');assert(calls.every(c=>c.dimensionFilterGroups[0].filters[0].operator==='equals'));
});
test('durable collection preserves good snapshot on errors, leases, cooldown and optimistic review conflicts',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'arena-opportunities-'));process.env.DATA_DIR=dir;
 const {db,run,one}=await import('../src/lib/db.mjs');const {collectOpportunities,opportunitySnapshot,reviewOpportunity,requestOpportunityRefresh}=await import('../src/lib/opportunity-store.mjs');
 try{
  run("INSERT INTO categories(id,name,slug) VALUES(900001,'Fixture','fixture')");run("INSERT INTO members(id,login,display_name,registered_at) VALUES(900001,'fixture','Fixture',1)");
  run("INSERT INTO posts(id,title,slug,content,category_id,author_id,created_at,updated_at) VALUES(1,?,?, 'fixture',900001,900001,1,1)",post.title,post.slug);
  const service={opportunityReport:async()=>fixture()};assert(await collectOpportunities(service,'first'));assert.equal(opportunitySnapshot().items.length,5);
  const legacy='/yazi/'+post.slug;
  const mixed=fixture();
  mixed.current_page=[
   metric(canonicalPost(post.slug),{impressions:60,clicks:2,position:8}),
   metric('https://arenaturka.com'+legacy+'/',{impressions:40,clicks:1,position:13}),
   metric('https://arenaturka.com/unknown/'+post.slug),
   metric('https://elsewhere.test'+legacy),
  ];
  mixed.previous_page=[metric('https://arenaturka.com'+legacy,{clicks:40})];
  run('UPDATE seo_opportunity_snapshot SET payload=?',JSON.stringify(mixed));
  const snapshot=opportunitySnapshot();
  assert.deepEqual(snapshot.counts,{pages:4,queries:1,matched:2,redirected:1});
  const ranking=snapshot.items.find(item=>item.type==='ranking');
  assert.deepEqual(ranking.current,metric(canonicalPost(post.slug),{impressions:100,clicks:3,ctr:.03,position:10}));
  assert.equal(snapshot.items.find(item=>item.type==='decline').previous.clicks,40);
  run('UPDATE seo_opportunity_snapshot SET payload=?',JSON.stringify(fixture()));
  assert.equal(await collectOpportunities(service,'second'),false);assert.equal(await requestOpportunityRefresh(),false);
  const item=opportunitySnapshot().items[0];assert.deepEqual(await reviewOpportunity(item.key,'planned',0,'editor'),{ok:true,version:1});assert.equal((await reviewOpportunity(item.key,'ignored',0,'stale')).status,409);assert.equal(opportunitySnapshot().items.find(i=>i.key===item.key).state,'planned');
  const before=one('SELECT payload FROM seo_opportunity_snapshot WHERE id=1').payload;
  run('UPDATE seo_opportunity_snapshot SET attempted_at=0,updated_at=0');assert(await collectOpportunities({opportunityReport:async()=>{throw {code:'access',secret:'private'};}},'failed'));assert.equal(one('SELECT payload FROM seo_opportunity_snapshot WHERE id=1').payload,before);assert.equal(opportunitySnapshot().error,'access');
  run('UPDATE seo_opportunity_snapshot SET attempted_at=?,updated_at=?',Date.now()-900001,Date.now());assert(await collectOpportunities(service,'retry'));assert.equal(opportunitySnapshot().error,'');
  run('UPDATE seo_opportunity_snapshot SET attempted_at=0,updated_at=0,lease_until=?',Date.now()+10000);assert.equal(await collectOpportunities(service,'blocked'),false);
  run('UPDATE seo_opportunity_snapshot SET lease_until=0');await collectOpportunities({opportunityReport:async()=>{run("UPDATE seo_opportunity_snapshot SET lease_owner='successor'");return {...fixture(),limit:123};}},'expired');assert.equal(one('SELECT payload FROM seo_opportunity_snapshot WHERE id=1').payload,before);
 }finally{db.close();rmSync(dir,{recursive:true,force:true});}
});
