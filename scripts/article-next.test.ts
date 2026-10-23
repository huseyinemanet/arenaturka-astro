import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
const code=ts.transpileModule(readFileSync(new URL('../src/lib/article-next.ts',import.meta.url),'utf8'),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText;
function harness(){
 const listeners=new Map<string,Function>();let timer:Function=()=>{};let top=1000;let focused=false;
 const card={hidden:true,dataset:{} as Record<string,string>,querySelector:()=>({addEventListener:(_event:string,fn:Function)=>listeners.set('dismiss',fn)})};
 const body={getBoundingClientRect:()=>({top,height:1000})};
 const document={hidden:false,activeElement:{matches:()=>focused},querySelector:(selector:string)=>selector==='[data-article-next]'?card:selector==='.native-article-body'?body:null,addEventListener:(event:string,fn:Function)=>listeners.set(event,fn),removeEventListener:(event:string)=>listeners.delete(event)};
 const window={innerHeight:800,scrollY:0,setTimeout:(fn:Function)=>{timer=fn;return 1;},addEventListener:(event:string,fn:Function)=>listeners.set(event,fn),removeEventListener:(event:string)=>listeners.delete(event)};
 const context=vm.createContext({exports:{},document,window,clearTimeout:()=>{},requestAnimationFrame:(fn:Function)=>{fn();return 0;},cancelAnimationFrame:()=>{}});
 vm.runInContext(code,context);(context.exports as {initArticleNext:Function}).initArticleNext();
 return {card,document,listeners,elapsed:()=>timer(),move:(value:number)=>{top=value;window.scrollY=1000;listeners.get('scroll')?.();},focus:(value:boolean)=>{focused=value;listeners.get('focusin')?.();}};
}
test('Next card needs both delay and article progress; dismiss stays closed and releases listeners',()=>{
 const h=harness();assert.equal(h.card.hidden,true);h.move(-100);assert.equal(h.card.hidden,true);h.elapsed();assert.equal(h.card.hidden,false);
 h.focus(true);assert.equal(h.card.hidden,true);h.focus(false);assert.equal(h.card.hidden,false);
 h.move(1000);assert.equal(h.card.hidden,true);h.move(-100);assert.equal(h.card.hidden,false);
 h.listeners.get('dismiss')?.();assert.equal(h.card.hidden,true);assert.equal(h.listeners.has('scroll'),false);
});
test('Time alone never opens card and Escape closes without automatic navigation',()=>{
 const h=harness();h.elapsed();assert.equal(h.card.hidden,true);h.move(-100);assert.equal(h.card.hidden,false);h.listeners.get('keydown')?.({key:'Escape'});assert.equal(h.card.hidden,true);
});
