import {loadAlbum} from '../../../lib/albums.mjs';
import {albumHtml} from '../../../lib/album-html.mjs';
import type {APIContext} from 'astro';
export const GET=({params,locals}:Pick<APIContext,'params'|'locals'>)=>{
 if(!locals.admin)return Response.json({error:'Oturum gerekli'},{status:401});
 const album=loadAlbum(params.id||'');return Response.json(album?{album,html:albumHtml(album)}:{error:'Albüm bulunamadı.'},{status:album?200:404,headers:{'Cache-Control':'private, no-store'}});
};
