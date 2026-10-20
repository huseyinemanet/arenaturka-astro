import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mediaUrl,validCover,uploadImage} from '../src/lib/media.mjs';
const url='https://res.cloudinary.com/dr0lghkx2/image/upload/v123/arenaturka/test.png';
test('Cloudinary delivery and cover allowlist preserve legacy references',()=>{
 assert.equal(mediaUrl({cloudinary_url:url,filename:'abc.png'}),url);
 assert.equal(mediaUrl({original_url:url,filename:'abc.png'}),url);
 assert.equal(mediaUrl({original_url:'https://elsewhere.com/image',filename:'abc.png'}),'/media/abc.png');
 assert.ok(validCover(url));assert.ok(validCover('/media/'+'a'.repeat(24)+'.png'));
 for(const bad of ['https://evil.com/image','https://res.cloudinary.com.evil.com/dr0lghkx2/image/upload/a','https://res.cloudinary.com/other/image/upload/a','javascript:alert(1)'])assert.equal(validCover(bad),false);
});
test('signed uploads reject provider errors and untrusted URLs',async()=>{
 const env={CLOUDINARY_CLOUD_NAME:'dr0lghkx2',CLOUDINARY_API_KEY:'key',CLOUDINARY_API_SECRET:'secret'},hash='a'.repeat(64);
 const fetcher=async(endpoint,options)=>{
  assert.equal(endpoint,'https://api.cloudinary.com/v1_1/dr0lghkx2/image/upload');
  const f=options.body,signed='overwrite=false&public_id=arenaturka/astro/'+hash+'&timestamp='+f.get('timestamp');
  assert.equal(f.get('signature'),createHash('sha1').update(signed+'secret').digest('hex'));assert.equal(f.get('file').size,3);
  return Response.json({secure_url:url,public_id:'arenaturka/astro/'+hash});};
 assert.equal(await uploadImage(Buffer.from('abc'),{hash,mime:'image/png',fetcher,env}),url);
 await assert.rejects(uploadImage(Buffer.from('abc'),{hash,env,fetcher:async()=>new Response('',{status:500})}));
 await assert.rejects(uploadImage(Buffer.from('abc'),{hash,env,fetcher:async()=>Response.json({secure_url:'https://evil.com/a',public_id:'arenaturka/astro/'+hash})}));
 await assert.rejects(uploadImage(Buffer.from('abc'),{hash,env:{}}));
});
