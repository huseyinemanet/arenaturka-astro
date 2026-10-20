import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const names=JSON.parse(fs.readFileSync(new URL('../public/tema/location-names-tr.json',import.meta.url),'utf8'));
const code=fs.readFileSync(new URL('../public/tema/location.js',import.meta.url),'utf8');
async function run({data={success:true,city:'Izmir',region:'Izmir',country_code:'TR'},ok=true,cached=null,blockedStorage=false,failed=false}={}){
 const rows=[{textContent:'',hidden:false},{textContent:'',hidden:false}],requests=[],stored=[],keys=[];
 const context={window:{},document:{querySelectorAll:()=>rows},navigator:new Proxy({},{get(){throw Error('Browser location must not be accessed');}}),AbortSignal,
  sessionStorage:{getItem(key){keys.push(key);if(blockedStorage)throw Error();return cached;},setItem(...args){if(blockedStorage)throw Error();stored.push(args);}},
  fetch:async(...args)=>{requests.push(args);if(args[0]==='/tema/location-names-tr.json')return{ok:true,json:async()=>names};if(failed)throw Error('Network failure');return{ok,json:async()=>data};}};
 vm.runInNewContext(code,context);await new Promise(setImmediate);return{rows,requests,stored,keys};
}
test('Automatically shows Turkish city with exactly one external provider and no browser permission',async()=>{
 const {rows,requests,stored,keys}=await run();
 for(const row of rows){assert.equal(row.textContent,'Konumunuz: İzmir');assert.equal(row.hidden,false);}
 assert.deepEqual(requests.map(r=>r[0]),['https://ipwho.is/?fields=success,city,region,country_code','/tema/location-names-tr.json']);
 assert.equal(requests[0][1].credentials,'omit');assert.equal(requests[0][1].referrerPolicy,'no-referrer');assert.equal(stored.length,1);
 assert.deepEqual(keys,['arena-ip-location-v4']);
});
test('Fresh session cache avoids repeated provider requests; expired cache refreshes',async()=>{
 const fresh=await run({cached:JSON.stringify({city:'Ankara',at:Date.now()})});assert.equal(fresh.requests.length,0);assert.match(fresh.rows[0].textContent,/Ankara/);
 const expired=await run({cached:JSON.stringify({city:'Ankara',at:Date.now()-3600001})});assert.equal(expired.requests.length,2);assert.match(expired.rows[0].textContent,/İzmir/);
});
test('Failures and missing city hide the row without inventing a location',async()=>{
 for(const options of [{ok:false},{failed:true},{data:{success:false}},{data:{success:true,city:''}},{data:{success:true,city:123}}]){
  const {rows,stored}=await run(options);assert.equal(stored.length,0);for(const row of rows){assert.equal(row.hidden,true);assert.equal(row.textContent,'');}
 }
});
test('Location still works when session storage is blocked or malformed',async()=>{
 for(const options of [{blockedStorage:true},{cached:'invalid json'}])assert.match((await run(options)).rows[0].textContent,/İzmir/);
});
test('Turkish provinces are localized and district fields are never displayed',async()=>{
 for(const [city,region,expected] of [['Gaziemir','Izmir','İzmir'],['Karabaglar','Izmir Province','İzmir'],['Cankaya','Ankara','Ankara'],['Istanbul','Istanbul','İstanbul'],['Eskisehir','Eskisehir','Eskişehir'],['Sanliurfa','Sanliurfa','Şanlıurfa']]){
  const result=await run({data:{success:true,city,region,country_code:'TR',district:'Other'}});
  assert.equal(result.rows[0].textContent,'Konumunuz: '+expected);
 }
});
test('Foreign city is shown without region or district',async()=>{
 const result=await run({data:{success:true,city:'Berlin',region:'Brandenburg',country_code:'DE',district:'Mitte'}});
 assert.equal(result.rows[0].textContent,'Konumunuz: Berlin');assert.equal(result.requests.length,1);
});

test('Footer requests wait until the location row approaches the viewport',async()=>{
 let intersect,disconnected=false;const requests=[];
 const parent={},row={textContent:'',hidden:false,parentElement:parent};
 class Observer{constructor(callback,options){intersect=callback;assert.equal(options.rootMargin,'400px');}observe(target){assert.equal(target,parent);}disconnect(){disconnected=true;}}
 const context={window:{IntersectionObserver:Observer},IntersectionObserver:Observer,document:{querySelectorAll:()=>[row]},AbortSignal,sessionStorage:{getItem:()=>null,setItem(){}},fetch:async url=>{requests.push(url);return{ok:true,json:async()=>({success:true,city:'Berlin',country_code:'DE'})};}};
 vm.runInNewContext(code,context);assert.equal(requests.length,0);
 intersect([{isIntersecting:false}]);assert.equal(requests.length,0);
 intersect([{isIntersecting:true}]);await new Promise(setImmediate);
 assert.equal(requests.length,1);assert.equal(row.textContent,'Konumunuz: Berlin');assert.equal(disconnected,true);
});
