import {readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {db,all,run,DATA_DIR} from '../src/lib/db.mjs';
import {uploadImage,isCloudinaryUrl} from '../src/lib/media.mjs';
import {createHash} from 'node:crypto';
const rows=all('SELECT * FROM media ORDER BY id');
let reused=0,uploaded=0,failed=0,index=0;
async function worker(){while(index<rows.length){const m=rows[index++];
 if(isCloudinaryUrl(m.cloudinary_url)){reused++;continue;}
 try{let url=m.original_url;
 if(!isCloudinaryUrl(url)){const bytes=await readFile(join(DATA_DIR,'media',m.filename));
 if(createHash('sha256').update(bytes).digest('hex')!==m.sha256)throw new Error('File hash mismatch');
 for(let attempt=0;;attempt++){try{url=await uploadImage(bytes,{hash:m.sha256,mime:m.mime});break;}catch(e){if(attempt>=2)throw e;await new Promise(r=>setTimeout(r,1000*(attempt+1)));}}uploaded++;
 }else reused++;
 run('UPDATE media SET cloudinary_url=? WHERE id=?',url,m.id);
 }catch(e){failed++;console.error(JSON.stringify({filename:m.filename,error:e.message}));}
 if((uploaded+reused+failed)%100===0)console.log(JSON.stringify({uploaded,reused,failed,total:rows.length}));}}
await Promise.all(Array.from({length:Math.min(12,Math.max(1,Number(process.env.MIGRATION_CONCURRENCY)||4))},worker));
const remaining=all('SELECT filename FROM media WHERE cloudinary_url IS NULL').length;
console.log(JSON.stringify({total:rows.length,uploaded,reused,failed,remaining}));db.close();if(failed||remaining)process.exitCode=1;
