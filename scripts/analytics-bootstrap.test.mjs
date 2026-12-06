import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
const code=readFileSync(new URL('../public/tema/analytics-bootstrap.js',import.meta.url),'utf8');
test('external analytics bootstrap preserves immediate configuration and deferred load once',()=>{
 for(const deferred of [false,true]){
  const events={},scripts=[],timers=[];
  const window={addEventListener:(name,fn)=>events[name]=fn,removeEventListener:name=>delete events[name]};
  const document={currentScript:{dataset:{deferTracking:deferred?'1':'0'}},readyState:'loading',head:{append:s=>scripts.push(s)},createElement:()=>({})};
  runInNewContext(code,{window,document,setTimeout:fn=>(timers.push(fn),timers.length),clearTimeout:()=>{}});
  assert.equal(window.dataLayer.length,2);
  assert.equal(window.dataLayer[1][0],'config');
  assert.equal(window.dataLayer[1][1],'G-KRNP581HEL');
  if(deferred){const pagehide=events.pagehide;timers[0]();pagehide();assert.equal(scripts.length,1);assert.equal(scripts[0].src,'https://www.googletagmanager.com/gtag/js?id=G-KRNP581HEL');}
  else assert.equal(scripts.length,0);
 }
});
