import test from 'node:test';
import assert from 'node:assert/strict';
import {MediaSelection,uploadMediaBatch,mediaImagesHtml} from '../src/lib/media-picker-model';
const item=(id:number)=>({id,name:id+'.png',alt:'Image '+id,url:'https://res.cloudinary.com/dr0lghkx2/image/upload/'+id+'.png',thumbnail:''});
test('Multiple selections retain click order, edited alt text, and unique records across batch additions',()=>{
 const selected=new MediaSelection();selected.toggle(item(3));selected.toggle(item(1));selected.current!.alt='Edited';selected.add(item(3));
 assert.deepEqual(selected.values.map(i=>i.id),[3,1]);assert.equal(selected.values[1].alt,'Edited');
 selected.toggle(item(3));assert.deepEqual(selected.values.map(i=>i.id),[1]);selected.toggle(item(3));assert.deepEqual(selected.values.map(i=>i.id),[1,3]);
 selected.clear();assert.equal(selected.items.size,0);assert.equal(selected.active,null);
 selected.multiple=false;selected.add(item(1));selected.add(item(2));assert.deepEqual(selected.values.map(i=>i.id),[2]);
});
test('Sequential batches preserve successful order and retry only failures without uploading invalid files',async()=>{
 const a=new File(['a'],'a.png',{type:'image/png'}),bad=new File(['text'],'bad.txt',{type:'text/plain'}),b=new File(['b'],'b.png',{type:'image/png'}),c=new File(['c'],'c.png',{type:'image/png'});
 const calls:string[]=[],progress:number[]=[];
 const result=await uploadMediaBatch([a,bad,b,c],async file=>{calls.push(file.name);if(file===b)throw new Error('Temporary failure');return item(file===a?1:3);},done=>progress.push(done));
 assert.deepEqual(calls,['a.png','b.png','c.png']);assert.deepEqual(result.items.map(i=>i.id),[1,3]);assert.deepEqual(result.failures.map(f=>f.file.name),['bad.txt','b.png']);assert.equal(progress.at(-1),4);
 const retry=await uploadMediaBatch(result.failures.map(f=>f.file),async file=>{calls.push(file.name);return item(2);},()=>{});
 assert.deepEqual(retry.items.map(i=>i.id),[2]);assert.equal(retry.failures[0].file.name,'bad.txt');assert.equal(calls.filter(f=>f==='a.png').length,1);
});
test('Bulk image HTML preserves order and escapes per-image alternative text',()=>{
 const a=item(2),b=item(1);a.alt='A "quote" <tag> & value';
 const html=mediaImagesHtml([a,b]);assert(html.indexOf('/2.png')<html.indexOf('/1.png'));assert(html.includes('alt="A &quot;quote&quot; &lt;tag&gt; &amp; value"'));assert.equal((html.match(/<img /g)||[]).length,2);
});

test('Configured upload limits apply to each file and allow the exact boundary',async()=>{
 const calls:string[]=[];const files=[new File([new Uint8Array(1024*1024)],'exact.png',{type:'image/png'}),new File([new Uint8Array(1024*1024+1)],'large.png',{type:'image/png'})];
 const result=await uploadMediaBatch(files,async file=>{calls.push(file.name);return item(1);},()=>{},1);assert.deepEqual(calls,['exact.png']);assert.equal(result.items.length,1);assert.match(result.failures[0].error,/1 MB/);
});
