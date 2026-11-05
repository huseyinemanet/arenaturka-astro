import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
const source=readFileSync(new URL('../public/tema/comments.js',import.meta.url),'utf8');
const tick=()=>new Promise(resolve=>setImmediate(resolve));
function runtime({failFirst=false,accepted=true}={}){
 let now=100000,calls=[],events=[],waits=[],submit,tokenCalls=0;
 const button={disabled:true,textContent:''},feedback={textContent:'',dataset:{},focus(){}},fallback={hidden:false},textarea={value:'Fixture comment',dispatchEvent:event=>events.push(event.type)};
 const form={action:'/yorum-gonder',elements:{post_id:{value:'34'},token:{value:''}},querySelector:selector=>selector==='button[type="submit"]'?button:selector==='.comment-feedback'?feedback:selector==='[data-comment-fallback]'?fallback:textarea,addEventListener:(type,fn)=>{if(type==='submit')submit=fn;}};
 const fetch=async(url,options)=>{calls.push({url,options,time:now});if(url.startsWith('/tema-servis')){tokenCalls++;if(failFirst&&tokenCalls===1)throw new Error('offline');return {ok:true,json:async()=>({token:'private-token-'+tokenCalls})};}return {ok:true,json:async()=>({message:'Accepted',accepted})};};
 class Clock extends Date{static now(){return now;}}
 runInNewContext(source,{document:{querySelectorAll:()=>[form],dispatchEvent:e=>events.push(e.type)},fetch,AbortSignal,Date:Clock,encodeURIComponent,FormData:class{constructor(form){this.token=form.elements.token.value;}},Event:class{constructor(type){this.type=type;}},CustomEvent:class{constructor(type){this.type=type;}},setTimeout:fn=>{waits.push(true);now+=2000;fn();}});
 return {button,feedback,fallback,textarea,calls,events,waits,submit:()=>submit({preventDefault(){}}),advance:ms=>now+=ms};
}
test('comment client obtains private token on mount, waits minimum age and retains success events',async()=>{
 const r=runtime();await tick();assert.equal(r.calls.length,1);assert.equal(r.calls[0].options.cache,'no-store');assert.equal(r.calls[0].options.credentials,'same-origin');assert.equal(r.button.disabled,false);assert.equal(r.fallback.hidden,true);
 await r.submit();assert.equal(r.calls.length,2);assert.equal(r.calls[1].options.body.token,'private-token-1');assert(r.waits.length);assert.deepEqual(r.events,['input','arena:comment-success']);assert.equal(r.textarea.value,'');assert.equal(r.button.disabled,false);
});
test('failed private load leaves fallback reachable and retries without dropping entered text',async()=>{
 const r=runtime({failFirst:true});await tick();assert.equal(r.fallback.hidden,false);assert.equal(r.textarea.value,'Fixture comment');await r.submit();assert.equal(r.calls.length,3);assert.equal(r.calls[2].options.body.token,'private-token-2');
});
test('expired tokens refresh and duplicate/spam accepted=false does not trigger analytics success',async()=>{
 const r=runtime({accepted:false});await tick();r.advance(24*3600000);await r.submit();assert.equal(r.calls.length,3);assert.equal(r.calls[2].options.body.token,'private-token-2');assert.deepEqual(r.events,['input']);
});
