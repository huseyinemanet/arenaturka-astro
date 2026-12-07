import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {parseDocument} from 'htmlparser2';
import {findAll} from 'domutils';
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
test('ordered deferred scripts configure analytics before page events in both tracking modes',()=>{
 const template=readFileSync(new URL('../src/components/Analytics.astro',import.meta.url),'utf8');
 const scripts=findAll(n=>n.name==='script',parseDocument(template).children);
 const bootstrap=scripts.findIndex(n=>n.attribs.src?.includes('analytics-bootstrap.js'));
 const eventsIndex=scripts.findIndex(n=>n.attribs.src?.includes('/analytics.js'));
 assert(bootstrap>=0&&eventsIndex>bootstrap);
 for(const i of [bootstrap,eventsIndex]){assert('defer' in scripts[i].attribs);assert(!('async' in scripts[i].attribs));}
 const eventsCode=readFileSync(new URL('../public/tema/analytics.js',import.meta.url),'utf8');
 for(const deferred of [false,true]){
  const window={addEventListener:()=>{},removeEventListener:()=>{}};
  const document={currentScript:{dataset:{deferTracking:deferred?'1':'0'}},readyState:'interactive',addEventListener:()=>{}};
  const context={window,document,setTimeout:()=>1,clearTimeout:()=>{}};
  runInNewContext(code,context);
  document.currentScript={dataset:{context:JSON.stringify({type:'category',category_id:3})}};
  runInNewContext(eventsCode,context);
  assert.deepEqual(Array.from(window.dataLayer,args=>args[0]),['js','config','event']);
  assert.equal(window.dataLayer[2][1],'view_board');
  assert.equal(window.dataLayer[2][2].board_id,3);
 }
});
