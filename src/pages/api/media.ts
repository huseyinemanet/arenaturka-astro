import type {MediaRow} from '../../lib/db-types';
import {all,one} from '../../lib/db.mjs';
import {mediaSelection} from '../../lib/media-view.mjs';
export const GET=({url,locals})=>{
 if(!locals.admin)return Response.json({error:'Oturum gerekli'},{status:401});
 const q=(url.searchParams.get('q')||'').trim().slice(0,150);
 const page=Math.min(10000,Math.max(1,Math.floor(Number(url.searchParams.get('page'))||1))),limit=32;
 const args=[q,...Array(4).fill('%'+q+'%')];
 const where=" WHERE (?='' OR alt LIKE ? OR filename LIKE ? OR title LIKE ? OR caption LIKE ?)";
 const total=one<{n:number}>('SELECT COUNT(*) n FROM media'+where,...args).n;
 const items=all<MediaRow>('SELECT * FROM media'+where+' ORDER BY id DESC LIMIT ? OFFSET ?',...args,limit,(page-1)*limit).map(mediaSelection);
 return Response.json({items,total,page,pages:Math.max(1,Math.ceil(total/limit))},{headers:{'Cache-Control':'private, no-store'}});
};
