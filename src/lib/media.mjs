import {createHash,createHmac} from 'node:crypto';
import {isCloudinaryUrl,isR2MediaUrl} from './asset-identity.mjs';
export {isCloudinaryUrl,isR2MediaUrl,mediaUrl,validCover} from './asset-identity.mjs';
/**
 * @param {Uint8Array} bytes
 * @param {{hash?:string,mime?:string,fetcher?:typeof fetch,env?:NodeJS.ProcessEnv}} [options]
 */
export async function uploadImage(bytes,{hash,mime,fetcher=fetch,env=process.env}={}){
 if(env.MEDIA_STORAGE_PROVIDER==='r2')return uploadR2Image(bytes,{hash,mime,fetcher,env});
 const cloud=env.CLOUDINARY_CLOUD_NAME,key=env.CLOUDINARY_API_KEY,secret=env.CLOUDINARY_API_SECRET;
 if(cloud!=='dr0lghkx2'||!key||!secret)throw new Error('Cloudinary configuration unavailable');
 const params={overwrite:'false',public_id:'arenaturka/astro/'+hash,timestamp:String(Math.floor(Date.now()/1000))};
 const signature=createHash('sha1').update(Object.keys(params).sort().map(k=>k+'='+params[k]).join('&')+secret).digest('hex');
 const form=new FormData();for(const [k,v] of Object.entries(params))form.set(k,v);
 form.set('api_key',key);form.set('signature',signature);form.set('file',new Blob([bytes],{type:mime}),'image');
 const response=await fetcher('https://api.cloudinary.com/v1_1/'+cloud+'/image/upload',{method:'POST',body:form,signal:AbortSignal.timeout(60000)});
 if(!response.ok)throw new Error('Cloudinary upload failed: '+response.status);
 const result=await response.json();
 if(!isCloudinaryUrl(result.secure_url)||result.public_id!==params.public_id)throw new Error('Invalid Cloudinary response');
 return result.secure_url;
}

const hmac=(key,value)=>createHmac('sha256',key).update(value,'utf8').digest();
const encodePath=value=>value.split('/').map(part=>encodeURIComponent(part).replace(/[!'()*]/g,c=>'%'+c.charCodeAt(0).toString(16).toUpperCase())).join('/');
/** Sign a single content-addressed R2 PUT without adding a runtime dependency. */
export async function uploadR2Image(bytes,{hash,mime,fetcher=fetch,env=process.env}={}){
 const endpoint=env.R2_ENDPOINT,bucket=env.R2_BUCKET,id=env.R2_ACCESS_KEY_ID,secret=env.R2_SECRET_ACCESS_KEY,base=env.MEDIA_PUBLIC_BASE_URL;
 let endpointUrl,baseUrl;
 try{endpointUrl=new URL(endpoint);baseUrl=new URL(base);}catch{throw new Error('R2 configuration unavailable');}
 if(endpointUrl.protocol!=='https:'||!/^https:\/\/[a-f0-9]{32}\.r2\.cloudflarestorage\.com$/.test(endpointUrl.origin)||
    endpointUrl.pathname!=='/'||endpointUrl.search||endpointUrl.hash||bucket!=='arenaturka-media'||
    !/^[A-Za-z0-9]{20,64}$/.test(id||'')||!/^[A-Fa-f0-9]{32,128}$/.test(secret||'')||
    baseUrl.origin!=='https://media.arenaturka.com'||baseUrl.pathname!=='/'||baseUrl.search||baseUrl.hash||
    !/^[a-f0-9]{64}$/.test(hash||'')||!['image/jpeg','image/png','image/gif','image/webp','image/avif'].includes(mime)){
  throw new Error('R2 configuration unavailable');
 }
 const extension={'image/jpeg':'jpg','image/png':'png','image/gif':'gif','image/webp':'webp','image/avif':'avif'}[mime];
 const filename=hash.slice(0,24)+'.'+extension,key='media/'+filename;
 const path='/'+encodePath(bucket+'/'+key),host=endpointUrl.host,now=new Date().toISOString().replace(/[:-]|\.\d{3}/g,''),date=now.slice(0,8);
 const payloadHash=createHash('sha256').update(bytes).digest('hex'),headers={
  'content-type':mime,'cache-control':'public, max-age=31536000, immutable',host,
  'x-amz-content-sha256':payloadHash,'x-amz-date':now,
 };
 const signedHeaders=Object.keys(headers).sort().join(';'),canonicalHeaders=Object.keys(headers).sort().map(name=>name+':'+headers[name].trim()+'\n').join('');
 const canonicalRequest=['PUT',path,'',canonicalHeaders,signedHeaders,payloadHash].join('\n');
 const scope=date+'/auto/s3/aws4_request',toSign=['AWS4-HMAC-SHA256',now,scope,createHash('sha256').update(canonicalRequest).digest('hex')].join('\n');
 const signingKey=hmac(hmac(hmac(hmac('AWS4'+secret,date),'auto'),'s3'),'aws4_request');
 headers.authorization='AWS4-HMAC-SHA256 Credential='+id+'/'+scope+', SignedHeaders='+signedHeaders+', Signature='+createHmac('sha256',signingKey).update(toSign).digest('hex');
 const requestHeaders={...headers};delete requestHeaders.host;
 let response;
 try{response=await fetcher(endpointUrl.origin+path,{method:'PUT',headers:requestHeaders,body:bytes,signal:AbortSignal.timeout(60000),redirect:'error'});}catch{throw new Error('R2 upload request failed');}
 if(response.status!==200&&response.status!==201){await response.body?.cancel();throw new Error('R2 upload failed: '+response.status);}
 const url=baseUrl.origin+'/'+key;
 if(!isR2MediaUrl(url))throw new Error('Invalid R2 delivery URL');
 return url;
}

export {mediaSelection} from './media-view.mjs';
