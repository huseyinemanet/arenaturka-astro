import {createHash} from 'node:crypto';
import {isCloudinaryUrl} from './asset-identity.mjs';
export {isCloudinaryUrl,mediaUrl,validCover} from './asset-identity.mjs';
/**
 * @param {Uint8Array} bytes
 * @param {{hash?:string,mime?:string,fetcher?:typeof fetch,env?:NodeJS.ProcessEnv}} [options]
 */
export async function uploadImage(bytes,{hash,mime,fetcher=fetch,env=process.env}={}){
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

export {mediaSelection} from './media-view.mjs';
