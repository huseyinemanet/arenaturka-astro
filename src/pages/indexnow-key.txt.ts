import {indexNowKey} from '../lib/indexnow.mjs';
import {SEO} from '../lib/site-config.mjs';
export const GET=()=>{
 const key=SEO.indexable&&process.env.INDEXNOW_ENABLED==='1'?indexNowKey():'';
 return new Response(key||'Bulunamadı',{status:key?200:404,headers:{'Content-Type':'text/plain; charset=utf-8','Cache-Control':'no-store'}});
};
