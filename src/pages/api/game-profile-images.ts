import type {APIRoute} from 'astro';
import {db} from '../../lib/db.mjs';
import {safeEqual} from '../../lib/core.mjs';
import {writeDatabase} from '../../lib/db-write.mjs';
import {profileBackgrounds} from '../../lib/games/profile-images.mjs';

type GameRow={id:number;cover_id:string;metadata:string;updated_at:number;next_at:number};
function game(value:unknown):GameRow|null{
 const id=Number(value);
 return Number.isSafeInteger(id)&&id>0?db.prepare('SELECT id,cover_id,metadata,updated_at,next_at FROM games WHERE id=?').get(id)||null:null;
}
function images(row:GameRow){
 return {images:profileBackgrounds(JSON.parse(row.metadata||'{}'),row.cover_id),updatedAt:row.updated_at};
}
export const GET:APIRoute=({locals,url})=>{
 if(!locals.admin)return new Response(null,{status:403});
 const row=game(url.searchParams.get('oyun'));
 return row?Response.json(images(row)):new Response(null,{status:404});
};
export const POST:APIRoute=async({locals,request})=>{
 if(!locals.admin||!safeEqual(request.headers.get('x-csrf-token')||'',locals.admin.csrf))return new Response(null,{status:403});
 const id=new URL(request.url).searchParams.get('oyun');
 return writeDatabase(()=>{
  const row=game(id);
  if(!row)return new Response(null,{status:404});
  const now=Date.now();
  const runtime=db.prepare('SELECT auth_error FROM game_runtime WHERE id=1').get();
  const queued=!runtime.auth_error&&now-row.updated_at>=60_000;
  if(queued&&row.next_at>=0)db.prepare('UPDATE games SET next_at=? WHERE id=?').run(-now,row.id);
  return Response.json({...images(row),queued,unavailable:!!runtime.auth_error});
 },{signal:request.signal});
};
