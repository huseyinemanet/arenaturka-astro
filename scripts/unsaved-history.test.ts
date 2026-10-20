import test from 'node:test';
import assert from 'node:assert/strict';
import {initUnsavedHistory} from '../src/lib/unsaved-history';

function fixture(dirtyInitially=false,hasPrevious=true){
 const previous={window:globalThis.window,document:globalThis.document};
 const win=new EventTarget(),doc=new EventTarget();
 const entries:any[]=hasPrevious?[{page:'list'},{page:'editor',otherState:'preserved'}]:[{page:'editor'}];
 let index=entries.length-1,dirty=dirtyInitially,ask=0,proceed:(()=>void)|undefined;
 const history={get state(){return entries[index];},get length(){return entries.length;},replaceState(state:any){entries[index]=state;},pushState(state:any){entries.splice(index+1);entries.push(state);index++;},go(delta:number){if(index+delta<0||index+delta>=entries.length)return;index+=delta;win.dispatchEvent(new Event('popstate'));}};
 Object.assign(globalThis,{window:Object.assign(win,{history}),document:doc});
 const guard=initUnsavedHistory({blocked:()=>dirty,requestLeave:async callback=>{ask++;proceed=()=>{dirty=false;callback();};}});
 return {win,doc,history,entries,guard,get index(){return index;},get ask(){return ask;},setDirty(value:boolean){dirty=value;},accept(){proceed?.();},show(delta:number){index+=delta;win.dispatchEvent(new Event('pageshow'));win.dispatchEvent(new Event('popstate'));},restore(){Object.assign(globalThis,previous);}};
}

test('Clean editors keep normal Back behavior without adding history',()=>{
 const f=fixture();try{assert.equal(f.entries.length,2);f.history.go(-1);assert.equal(f.index,0);assert.equal(f.ask,0);}finally{f.restore();}
});
test('Repeated Stay keeps exactly one guard; Leave reaches the original previous page',async()=>{
 const f=fixture();try{
  f.setDirty(true);f.doc.dispatchEvent(new Event('input'));await Promise.resolve();
  assert.equal(f.entries.length,3);assert.equal(f.history.state.otherState,'preserved');
  f.doc.dispatchEvent(new Event('change'));await Promise.resolve();assert.equal(f.entries.length,3);
  for(let attempt=1;attempt<=3;attempt++){f.history.go(-1);assert.equal(f.ask,attempt);assert.equal(f.index,2);assert.equal(f.entries.length,3);}
  f.accept();assert.equal(f.index,0);assert.equal(f.history.state.page,'list');
 }finally{f.restore();}
});
test('Undoing all edits skips the extra entry with one Back action',()=>{
 const f=fixture(true);try{assert.equal(f.entries.length,3);f.setDirty(false);f.history.go(-1);assert.equal(f.index,0);assert.equal(f.ask,0);}finally{f.restore();}
});
test('A restored editor normalizes its guard without showing a leave dialog on entry',()=>{
 const f=fixture(true);try{
  f.setDirty(false);f.history.go(-1);assert.equal(f.index,0);
  f.show(1);assert.equal(f.index,2);assert.equal(f.ask,0);
  f.setDirty(true);f.guard.refresh();f.history.go(-1);assert.equal(f.index,2);assert.equal(f.ask,1);
 }finally{f.restore();}
});
test('A direct entry without a previous page does not manufacture a Back destination',()=>{
 const f=fixture(true,false);try{assert.equal(f.entries.length,1);assert.equal(f.ask,0);}finally{f.restore();}
});
