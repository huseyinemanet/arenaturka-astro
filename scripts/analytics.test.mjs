import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const code=fs.readFileSync(new URL('../public/tema/analytics.js',import.meta.url),'utf8');
function browser(context){
 const events=[],listeners=new Map(),timers=new Map();let now=0,nextTimer=0;
 const add=(type,fn)=>{if(!listeners.has(type))listeners.set(type,new Set());listeners.get(type).add(fn);};
 const remove=(type,fn)=>listeners.get(type)?.delete(fn);
 const hiddenCopy={getBoundingClientRect:()=>({height:0,top:0})};
 const visibleCopy={getBoundingClientRect:()=>({height:2000,top:1000})};
 const document={currentScript:{dataset:{context:JSON.stringify(context)}},readyState:'complete',hidden:false,querySelectorAll:()=>[hiddenCopy,visibleCopy],addEventListener:add,removeEventListener:remove};
 const window={innerHeight:800,gtag:(...args)=>events.push(args),addEventListener:add,removeEventListener:remove};
 vm.runInNewContext(code,{document,window,performance:{now:()=>now},setInterval:fn=>{timers.set(++nextTimer,fn);return nextTimer;},clearInterval:id=>timers.delete(id)});
 return {events,document,window,visibleCopy,timers,fire:(type,detail={})=>[...(listeners.get(type)||[])].forEach(fn=>fn({detail})),advance:ms=>{now+=ms;[...timers.values()].forEach(fn=>fn());}};
}
test('Reading waits for visible time and article progress; hidden replicas and bfcache never duplicate it',()=>{
 const b=browser({type:'post',post_id:12,category_id:3});
 assert.equal(b.events[0][1],'view_topic');
 b.advance(30000);assert.equal(b.events.length,1); // Enough time, but article has not been reached.
 b.document.hidden=true;b.fire('visibilitychange');b.advance(120000);
 b.document.hidden=false;b.fire('visibilitychange');
 b.visibleCopy.getBoundingClientRect=()=>({height:2000,top:-800});b.fire('scroll');
 assert.equal(b.events.length,2);assert.equal(b.events[1][1],'content_read');
 assert.equal(b.events[1][2].visible_seconds,30);assert.equal(b.timers.size,0);
 b.fire('pagehide');b.fire('pageshow');b.advance(60000);assert.equal(b.events.length,2);
 const c=browser({type:'post',post_id:13});c.visibleCopy.getBoundingClientRect=()=>({height:1000,top:0});
 c.advance(10000);c.document.hidden=true;c.fire('visibilitychange');c.advance(90000);
 c.document.hidden=false;c.fire('visibilitychange');c.advance(19000);assert.equal(c.events.length,1);
 c.advance(1000);assert.equal(c.events[1][1],'content_read');
});
test('Search results redact contact details and do not repeat the search event on pagination',()=>{
 const b=browser({type:'search',page:1,search_term:'Minecraft user@example.com +90 555 123 45 67',result_count:0,search_type:'posts'});
 assert.deepEqual(b.events.map(e=>e[1]),['search','search_no_results']);
 assert.equal(b.events[0][2].search_term,'Minecraft [redacted] [redacted]');
 assert.equal(browser({type:'search',page:2,search_term:'Minecraft'}).events.length,0);
});
test('Interaction events allow only page numbers and content IDs, never form content',()=>{
 const b=browser({});
 b.fire('arena:load-more-click',{page:2});b.fire('arena:load-more-success',{page:2});
 b.fire('arena:comment-success',{postId:42,name:'Private name',email:'user@example.com',comment:'Private message'});
 assert.deepEqual(b.events.map(e=>e[1]),['load_more_click','load_more','comment_submit']);
 assert.equal(b.events[2][2].content_id,'post_42');
 assert(!JSON.stringify(b.events).includes('Private'));assert(!JSON.stringify(b.events).includes('user@example.com'));
 b.window.gtag=()=>{throw Error('Blocked analytics');};
 assert.doesNotThrow(()=>b.fire('arena:load-more-click',{page:3}));
});
