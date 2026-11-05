import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import ts from 'typescript';
const source=ts.transpileModule(readFileSync(new URL('../src/lib/poll-runtime.ts',import.meta.url),'utf8').replace(/^import .*;\n/gm,'').replace('export async function','async function'),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext}}).outputText;
const poll=id=>({id,version:'',question:'Public question',open:true,endsAt:null,total:0,selected:null,options:[{id:1,label:'One',votes:0,percent:0},{id:2,label:'Two',votes:0,percent:0}]});
async function runtime({selected=null,fail=false,missing=false}={}){
 const calls=[],stage={innerHTML:'SSR placeholder',addEventListener(){},querySelectorAll:()=>[]},notice={textContent:'',setAttribute(){}},nav={},button={addEventListener(){}};
 const root={dataset:{},querySelector:s=>s==='[data-poll-data]'?{textContent:JSON.stringify([poll(1),poll(2)])}:s==='[data-poll-stage]'?stage:s==='[data-poll-notice]'?notice:s==='.arena-polls-navigation'?nav:button,addEventListener(){}};
 let active=0,maxActive=0;
 const context={document:{querySelector:()=>root},fetch:async(url,options)=>{active++;maxActive=Math.max(maxActive,active);calls.push({url,options});await Promise.resolve();active--;if(fail)throw new Error('offline');return {ok:!missing,status:missing?404:200,json:async()=>({poll:{...poll(Number(url.split('/').at(-1))),version:'private-version',selected}})};},AbortSignal,matchMedia:()=>({matches:true,addEventListener(){},removeEventListener(){}}),buttonVariants:()=>'',notifyAdmin(){},window:{setInterval:()=>1,addEventListener(){}},clearInterval(){}};
 await runInNewContext(source+'\ninitPollSidebar();',context);
 return {calls,stage,notice,root,maxActive};
}
test('polls hydrate private state sequentially before rendering the voter selection',async()=>{
 const r=await runtime({selected:2});assert.equal(r.calls.length,2);assert.equal(r.maxActive,1);assert(r.calls.every(c=>c.options.cache==='no-store'&&c.options.credentials==='same-origin'));assert(r.stage.innerHTML.includes('Senin oyun'));assert(r.stage.innerHTML.includes('Oy kullandın'));
 const anon=await runtime();assert(!anon.stage.innerHTML.includes('Senin oyun'));assert(anon.stage.innerHTML.includes('Oy ver'));
});
test('unavailable private poll state never exposes a usable stale shared voting form',async()=>{
 const r=await runtime({fail:true});assert.equal(r.stage.innerHTML,'SSR placeholder');assert(r.notice.textContent.includes('yenileyip'));const missing=await runtime({missing:true});assert.equal(missing.root.hidden,true);
});
