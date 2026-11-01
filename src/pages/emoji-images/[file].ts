import {db} from '../../lib/db.mjs';
export const GET=({params})=>{
 if(!/^[a-f0-9]{64}\.(svg|png|gif|webp)$/.test(params.file))return new Response(null,{status:404});
 const raw=db.prepare('SELECT value FROM settings WHERE key=?').get('emoji-image:/emoji-images/'+params.file)?.value;
 const item=raw?JSON.parse(String(raw)):null;
 if(!item)return new Response(null,{status:404});
 return new Response(Buffer.from(item.image,'base64'),{headers:{'Content-Type':item.ext==='svg'?'image/svg+xml':'image/'+item.ext,'Cache-Control':'public, max-age=3600','X-Content-Type-Options':'nosniff','Content-Security-Policy':"default-src 'none'; sandbox"}});
};
