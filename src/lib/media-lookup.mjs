import {all} from './db.mjs';
import {requestMemo} from './request-performance.mjs';
import {mediaReferenceKey} from './asset-identity.mjs';
const filenameFor=url=>{try{const u=new URL(url,'https://arenaturka.com');if(u.pathname.startsWith('/media/')&&['arenaturka.com','www.arenaturka.com','localhost','127.0.0.1'].includes(u.hostname))return u.pathname.slice(7);}catch{}return '';};
function referenceIndex(){return requestMemo('media-reference-index',()=>{
 const rows=all('SELECT id,filename,original_url,cloudinary_url FROM media ORDER BY id');
 const index=new Map();let cursor=0;
 // Build the deterministic identity index incrementally. Common early matches
 // do not normalize the entire catalog; every reference is visited at most once.
 return {get(key){
  while(!index.has(key)&&cursor<rows.length){const row=rows[cursor++];
   for(const url of ['/media/'+row.filename,row.original_url,row.cloudinary_url].filter(Boolean)){
    const normalized=mediaReferenceKey(url);if(!index.has(normalized))index.set(normalized,row.id);
   }
  }
  return index.get(key);
 }};
});}
export function preloadMediaMetadata(input){
 const urls=[...new Set(input.filter(Boolean))],result=new Map();
 for(let offset=0;offset<urls.length;offset+=60){
  const batch=urls.slice(offset,offset+60),filenames=batch.map(filenameFor),marks=batch.map(()=>'?').join(',');
  const rows=all(`SELECT * FROM media WHERE filename IN (${marks}) OR cloudinary_url IN (${marks}) OR original_url IN (${marks}) ORDER BY id DESC`,...filenames,...batch,...batch);
  const missing=new Map();
  for(const url of batch){const filename=filenameFor(url),direct=rows.find(row=>row.filename===filename||row.cloudinary_url===url||row.original_url===url);if(direct)result.set(url,direct);else missing.set(url,referenceIndex().get(mediaReferenceKey(url))??null);}
  const ids=[...new Set([...missing.values()].filter(id=>id!==null))];
  const fallback=ids.length?new Map(all(`SELECT * FROM media WHERE id IN (${ids.map(()=>'?').join(',')})`,...ids).map(row=>[row.id,row])):new Map();
  for(const [url,id]of missing)result.set(url,fallback.get(id)||null);
  for(const url of batch)requestMemo('media-url:'+url,()=>result.get(url));
 }
 return result;
}
export function mediaMetadataForUrl(url){return !url?null:requestMemo('media-url:'+url,()=>preloadMediaMetadata([url]).get(url)||null);}
