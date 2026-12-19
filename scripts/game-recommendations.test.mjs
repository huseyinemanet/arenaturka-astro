import {test} from 'node:test';
import assert from 'node:assert/strict';
import {recommendBoth,recommend,cleanPreferences} from '../src/lib/games/recommendations.mjs';
const now=1800000000000;
const game=(id,extra={})=>({id,name:'Game '+id,releases:[{platform:'PC',date:now-1000,early:false}],modes:['Single player'],genres:['Adventure'],traits:['Adventure','Open world'],languages:[],series:[],score:80,hours:0,free:false,...extra});
test('platform-specific release cannot be replaced by an earlier release on another platform',()=>{
 const g=game(1,{releases:[{platform:'PC',date:now-1},{platform:'PS5',date:now+1000}]});
 assert.equal(recommend([g],{platforms:['PS5']},{now}).length,0);
 assert.equal(recommend([g],{platforms:['PS5']},{now,upcoming:true}).length,1);
 assert.equal(recommend([g],{platforms:['PC']},{now,upcoming:true}).length,0);
});
test('unknown language, free, mode and duration cannot satisfy hard requirements',()=>{
 for(const p of [{languages:['Interface']},{free:true},{mode:'Co-operative'},{duration:'weekend'}])assert.equal(recommend([game(1,{score:100})],p,{now}).length,0);
 const g=game(2,{languages:['Interface'],free:true,modes:['Co-operative'],hours:8});
 assert.equal(recommend([g],{languages:['Interface'],free:true,mode:'Co-operative',duration:'weekend'},{now}).length,1);
});
test('exclusions and hidden games win over high scores',()=>{
 assert.deepEqual(recommend([game(1),game(2,{traits:['Horror'],score:100}),game(3,{releases:[{platform:'PC',date:now-1,early:true}]})],{hidden:[1],exclude:['Horror','early']},{now}),[]);
});
test('series diversity and unseen preference',()=>{
 const rows=Array.from({length:10},(_,i)=>game(i+1,{series:i<6?['Series']:[]}));
 const result=recommend(rows,{seen:[7]},{now});
 assert.ok(result.filter(g=>g.series.includes('Series')).length<=2);
 assert.equal(result.at(-1).id,7);
});
test('similarity requires evidence, excludes source, honors selected trait',()=>{
 const rows=[game(1),game(2),game(3,{traits:['Racing'],genres:['Racing']})];
 assert.deepEqual(recommend(rows,{seed:1,traits:['Open world']},{now}).map(g=>g.id),[2]);
 assert.deepEqual(recommend(rows,{seed:999},{now}),[]);
});
test('surprise exhausts unseen candidates before repeating, handles empty pool',()=>{
 assert.equal(recommend([game(1),game(2)],{seen:[1]},{now,surprise:true})[0].id,2);
 assert.deepEqual(recommend([],{},{now,surprise:true}),[]);
});
test('unanswered dimensions do not fabricate reasons and malformed lists are bounded',()=>{
 assert.deepEqual(recommend([game(1)],{},{now})[0].reasons,['Yayınlanmış oyunlar arasından keşif önerisi']);
 assert.deepEqual(cleanPreferences({platforms:'PS5',languages:['unknown'],hidden:['1',1]}).hidden,[1]);
});

test('shared scoring keeps platform availability, hidden games and series limits separate',()=>{
 const rows=Array.from({length:30},(_,i)=>game(i+1,{
   releases:[{platform:'PC',date:i<15?now:now+1},{platform:'PS5',date:now+1}],
   series:i%2?['Same']:[],
 }));
 for(const prefs of [{},{platforms:['PS5']},{platforms:['PC'],hidden:[2,16]},{seed:8},{seed:999}]){
   const result=recommendBoth(rows,prefs,{now});
   assert.deepEqual(result.games,recommend(rows,prefs,{now}));
   assert.deepEqual(result.upcoming,recommend(rows,prefs,{now,upcoming:true,limit:3}));
   assert.ok(result.games.every(g=>!result.upcoming.some(x=>x.id===g.id)));
 }
 assert.equal(recommendBoth(rows,{}, {now}).games.length,7);
 assert.equal(recommendBoth(rows,{}, {now}).upcoming.length,3);
});
