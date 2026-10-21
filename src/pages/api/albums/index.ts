import {listAlbums} from '../../../lib/albums.mjs';
import type {APIContext} from 'astro';
export const GET=({url,locals}:Pick<APIContext,'url'|'locals'>)=>{
 if(!locals.admin)return Response.json({error:'Oturum gerekli'},{status:401});
 return Response.json(listAlbums((url.searchParams.get('q')||'').trim().slice(0,150),Math.min(10000,Math.max(1,Math.floor(Number(url.searchParams.get('page'))||1)))),{headers:{'Cache-Control':'private, no-store'}});
};
