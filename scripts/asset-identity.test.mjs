import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,existsSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {execFileSync} from 'node:child_process';
import {mediaReferenceKey,referencedMedia,isCloudinaryUrl,isR2MediaUrl,mediaUrl,validCover} from '../src/lib/asset-identity.mjs';

test('Pure asset identity imports without creating a database or initializing pages',()=>{
 const root=mkdtempSync(join(tmpdir(),'arena-pure-assets-')),data=join(root,'must-not-exist');
 try{
  execFileSync(process.execPath,['--input-type=module','-e',`await import(${JSON.stringify(new URL('../src/lib/asset-identity.mjs',import.meta.url).href)});await import(${JSON.stringify(new URL('../src/lib/media-view.mjs',import.meta.url).href)});`],{env:{...process.env,DATA_DIR:data}});
  assert.equal(existsSync(data),false);
 }finally{rmSync(root,{recursive:true,force:true});}
});

test('Asset identity preserves aliases, delivery transforms, entities and reference boundaries',()=>{
 const file='a'.repeat(24)+'.png',local='/media/'+file;
 for(const host of ['arenaturka.com','www.arenaturka.com','localhost','127.0.0.1'])assert.equal(mediaReferenceKey('https://'+host+local+'?v=2#image'),'local:'+local);
 assert.notEqual(mediaReferenceKey('https://external.test'+local),mediaReferenceKey(local));
 const cloud='https://res.cloudinary.com/dr0lghkx2/image/upload/v123/arena/asset.png';
 const r2='https://media.arenaturka.com/media/'+('a'.repeat(24))+'.png';
 const variants=[cloud,cloud.replace('/v123/','/c_limit,w_640,f_webp,q_auto:good/v999/').replace('.png','.webp'),cloud+'?x=1&amp;y=2#cover'];
 for(const source of variants)assert.equal(mediaReferenceKey(source),'cloud:/dr0lghkx2:arena/asset');
 assert.equal(mediaReferenceKey('%ZZ'),'');
 const keys=new Set([mediaReferenceKey(cloud),mediaReferenceKey(local)]);
 assert(referencedMedia('<img src="'+variants[1]+'">',keys));
 assert(referencedMedia(JSON.stringify({cover:cloud}).replaceAll('/','\\/'),keys));
 assert(referencedMedia('<img src="'+local+'">',keys));
 assert(!referencedMedia('<img src="https://different.test/asset.png">',keys));
 assert.equal(isCloudinaryUrl(cloud),true);
 assert.equal(isR2MediaUrl(r2),true);assert.equal(mediaReferenceKey(r2),'local:/media/'+('a'.repeat(24))+'.png');
 assert.equal(isCloudinaryUrl(cloud.replace('https://','https://user:password@')),false);
 assert.equal(validCover(local),true);assert.equal(validCover('javascript:alert(1)'),false);
 assert.equal(mediaUrl({filename:file,cloudinary_url:cloud,original_url:'https://other.test/x'}),cloud);
 assert.equal(mediaUrl({filename:file,original_url:cloud}),cloud);
 assert.equal(mediaUrl({filename:file,cloudinary_url:r2}),r2);assert.equal(validCover(r2),true);
 assert.equal(mediaUrl({filename:file,original_url:'https://other.test/x'}),local);
});

test('Legacy media exports retain the same function identities',()=>{
 const data=mkdtempSync(join(tmpdir(),'arena-media-exports-'));
 try{
  const identity=new URL('../src/lib/asset-identity.mjs',import.meta.url).href;
  const deletion=new URL('../src/lib/delete-media.mjs',import.meta.url).href;
  const media=new URL('../src/lib/media.mjs',import.meta.url).href;
  const view=new URL('../src/lib/media-view.mjs',import.meta.url).href;
  execFileSync(process.execPath,['--input-type=module','-e',`import assert from 'node:assert/strict';const pure=await import(${JSON.stringify(identity)});const old=await import(${JSON.stringify(deletion)});const upload=await import(${JSON.stringify(media)});const view=await import(${JSON.stringify(view)});assert.equal(upload.mediaSelection,view.mediaSelection);for(const k of ['mediaReferenceKey','referencedMedia'])assert.equal(old[k],pure[k]);for(const k of ['isCloudinaryUrl','mediaUrl','validCover'])assert.equal(upload[k],pure[k]);`],{env:{...process.env,DATA_DIR:data},stdio:'pipe'});
 }finally{rmSync(data,{recursive:true,force:true});}
});
