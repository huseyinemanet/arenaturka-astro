import test from 'node:test';
import assert from 'node:assert/strict';
import {publishDraftSelection,type DraftSelection} from '../src/lib/bulk-publish';
const entries:DraftSelection[]=Array.from({length:3},(_,i)=>({id:i+1,version:7,title:'Haber '+(i+1)}));
test('Selected draft versions are sent sequentially, conflicts are reported and remaining work continues',async()=>{
 const calls:number[]=[],versions:string[]=[],progress:boolean[]=[];let active=0;
 const results=await publishDraftSelection(entries,'test',{send:async(_url,options)=>{
  assert.equal(active++,0);const form=options!.body as FormData;calls.push(Number(form.get('id')));versions.push(String(form.get('version')));assert.equal(form.get('csrf'),'test');assert.equal(form.get('action'),'publish-post');
  await Promise.resolve();active--;return Response.json({ok:calls.length!==2,message:'Sonuç'},{status:calls.length===2?409:200});
 },progress:r=>progress.push(r.ok)});
 assert.deepEqual(calls,[1,2,3]);assert.deepEqual(versions,['7','7','7']);assert.deepEqual(progress,[true,false,true]);assert.equal(results.length,3);
});
test('Lost authorization, network uncertainty and a stop request halt remaining publications',async()=>{
 for(const status of [403,503,0]){let count=0;const result=await publishDraftSelection(entries,'test',{send:async()=>{count++;if(!status)throw new Error('network');return Response.json({ok:false,message:'Durdu'},{status});}});assert.equal(count,1);assert.equal(result.length,1);assert.equal(result[0].ok,false);}
 let stop=false,count=0;await publishDraftSelection(entries,'test',{send:async()=>{count++;return Response.json({ok:true,message:'Yayımlandı'});},progress:()=>{stop=true;},stopped:()=>stop});assert.equal(count,1);
});
test('Empty, oversized, duplicate or unversioned selections fail without requests',async()=>{
 for(const invalid of [[],[entries[0],entries[0]],[{...entries[0],version:0}],Array.from({length:101},(_,i)=>({...entries[0],id:i+1}))])await assert.rejects(publishDraftSelection(invalid,'test',{send:async()=>{throw new Error('Must not send');}}),/100 taslak/);
});
