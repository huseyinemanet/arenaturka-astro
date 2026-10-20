import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
const dir=mkdtempSync(join(tmpdir(),'arena-preview-'));process.env.DATA_DIR=dir;
const {db,run,one}=await import('../src/lib/db.mjs');
const {mediaPreview}=await import('../src/lib/media-preview.mjs');
const cloud='https://res.cloudinary.com/dr0lghkx2/image/upload/v123/arenaturka/test.png';
const file='a'.repeat(24)+'.png';
run('INSERT INTO media(filename,original_url,cloudinary_url,sha256,mime,size,created_at) VALUES(?,?,?,?,?,?,?)',file,cloud,cloud,'hash','image/png',2000000,1);
test('Legacy and new Cloudinary covers deliver the same small preview without mutating originals',()=>{
 const expected=cloud.replace('/upload/','/upload/c_limit,w_160,f_webp,q_auto:good/');
 assert.equal(mediaPreview('/media/'+file),expected);assert.equal(mediaPreview(cloud),expected);
 assert.equal(one('SELECT cloudinary_url FROM media WHERE filename=?',file).cloudinary_url,cloud);
 assert.match(mediaPreview('/media/'+file,640),/w_640/);
});
test('Missing files and unrecognized origins retain their existing fallback',()=>{
 for(const source of ['/media/'+'b'.repeat(24)+'.png','/tema/avatars/fallback.svg','https://example.com/image.png',''])assert.equal(mediaPreview(source),source);
});
test.after(()=>{db.close();rmSync(dir,{recursive:true,force:true});});
