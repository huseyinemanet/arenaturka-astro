import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mediaUrl,validCover,uploadImage,uploadR2Image,isR2MediaUrl} from '../src/lib/media.mjs';
const url='https://res.cloudinary.com/dr0lghkx2/image/upload/v123/arenaturka/test.png';
const r2='https://media.arenaturka.com/media/'+('a'.repeat(24))+'.png';
test('Cloudinary delivery and cover allowlist preserve legacy references',()=>{
 assert.equal(mediaUrl({cloudinary_url:url,filename:'abc.png'}),url);
 assert.equal(mediaUrl({original_url:url,filename:'abc.png'}),url);
 assert.equal(mediaUrl({original_url:'https://elsewhere.com/image',filename:'abc.png'}),'/media/abc.png');
 assert.ok(validCover(url));assert.ok(validCover('/media/'+'a'.repeat(24)+'.png'));
 assert.ok(validCover(r2));assert.equal(isR2MediaUrl(r2),true);
 for(const bad of ['https://evil.com/image','https://res.cloudinary.com.evil.com/dr0lghkx2/image/upload/a','https://res.cloudinary.com/other/image/upload/a','javascript:alert(1)'])assert.equal(validCover(bad),false);
});
test('R2 uploads are signed for the dedicated bucket and return only the managed public URL',async()=>{
 const hash='a'.repeat(64),bytes=Buffer.from('abc'),env={MEDIA_STORAGE_PROVIDER:'r2',R2_ENDPOINT:'https://4ec156e74532681dc2cf6e03514421b9.r2.cloudflarestorage.com',R2_BUCKET:'arenaturka-media',R2_ACCESS_KEY_ID:'A'.repeat(32),R2_SECRET_ACCESS_KEY:'b'.repeat(64),MEDIA_PUBLIC_BASE_URL:'https://media.arenaturka.com'};
 const result=await uploadImage(bytes,{hash,mime:'image/png',env,fetcher:async(endpoint,options)=>{
  assert.equal(endpoint,'https://4ec156e74532681dc2cf6e03514421b9.r2.cloudflarestorage.com/arenaturka-media/media/'+hash.slice(0,24)+'.png');
  assert.equal(options.method,'PUT');assert.equal(options.headers['content-type'],'image/png');assert.equal(options.headers['cache-control'],'public, max-age=31536000, immutable');assert.equal(options.headers['x-amz-content-sha256'],createHash('sha256').update(bytes).digest('hex'));
  assert.match(options.headers.authorization,/^AWS4-HMAC-SHA256 Credential=A{32}\/\d{8}\/auto\/s3\/aws4_request, SignedHeaders=cache-control;content-type;host;x-amz-content-sha256;x-amz-date, Signature=[a-f0-9]{64}$/);
  return new Response(null,{status:200});
 }});
 assert.equal(result,r2);
 await assert.rejects(uploadR2Image(bytes,{hash,mime:'image/png',env:{...env,MEDIA_PUBLIC_BASE_URL:'https://evil.test'},fetcher:async()=>new Response(null,{status:200})}));
 await assert.rejects(uploadR2Image(bytes,{hash,mime:'image/png',env,fetcher:async()=>new Response('secret body',{status:403})}),/R2 upload failed: 403/);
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
