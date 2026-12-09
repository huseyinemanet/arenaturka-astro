import type {APIRoute} from 'astro';
import {db} from '../../lib/db.mjs';
import {safeEqual} from '../../lib/core.mjs';
import {writeDatabase} from '../../lib/db-write.mjs';
import {storeLinks} from '../../lib/game-card-presentation';
import {editorialFields,metadataFields,formatProfileField} from '../../lib/games/profile-fields.mjs';
import {providerAvailable} from '../../lib/games/igdb.mjs';
import {profileBackgrounds} from '../../lib/games/profile-images.mjs';

type GameRow={id:number;igdb_id:number;name:string;cover_id:string;metadata:string;updated_at:number;next_at:number};
function game(value:unknown):GameRow|null{
 const id=Number(value);
 return Number.isSafeInteger(id)&&id>0?db.prepare('SELECT id,igdb_id,name,cover_id,metadata,updated_at,next_at FROM games WHERE id=?').get(id)||null:null;
}
function snapshot(row:GameRow,includeFields:boolean){
 const metadata=JSON.parse(row.metadata||'{}');
 const images=profileBackgrounds(metadata,row.cover_id);
 const base={images,updatedAt:row.updated_at};
 if(!includeFields)return base;
 const values={
  ...metadata,name:row.name,hero:images[0],
  cover:row.cover_id?'https://images.igdb.com/igdb/image/upload/t_cover_big/'+row.cover_id+'.jpg':undefined,
  screenshots:metadata.screenshots?.filter(id=>/^[A-Za-z0-9_]{3,40}$/.test(id)),
  websites:storeLinks(metadata.websites).map(row=>row.url),
  ratings:metadata.ratings?.filter(row=>['PEGI','ESRB'].includes(row.organization)),
  videos:metadata.videos?.map(row=>({...row,name:row.name.replace(/[|\r\n]/g,' ')})),
 };
 const fields:Record<string,string>={};
 for(const [key,field] of Object.entries({...metadataFields,...editorialFields})){
  if(values[key]==null||(Array.isArray(values[key])&&!values[key].length))continue;
  try{
   const input=formatProfileField(field,values[key]);
   if(input){field.parse(input);fields[key]=input;}
  }catch{/* Omit provider values the editor cannot save. */}
 }
 return {...base,fields};
}
export const GET:APIRoute=({locals,url})=>{
 if(!locals.admin)return new Response(null,{status:403});
 const row=game(url.searchParams.get('oyun'));
 return row?Response.json(snapshot(row,url.searchParams.has('fields'))):new Response(null,{status:404});
};
export const POST:APIRoute=async({locals,request})=>{
 if(!locals.admin||!safeEqual(request.headers.get('x-csrf-token')||'',locals.admin.csrf))return new Response(null,{status:403});
 const params=new URL(request.url).searchParams;
 const id=params.get('oyun');
 const includeFields=params.has('fields');
 return writeDatabase(()=>{
  const row=game(id);
  if(!row)return new Response(null,{status:404});
  const now=Date.now();
  const runtime=db.prepare('SELECT auth_error FROM game_runtime WHERE id=1').get();
  const worker=includeFields?db.prepare('SELECT heartbeat FROM background_worker_state WHERE id=1').get():null;
  const unavailable=row.igdb_id<0||!!runtime.auth_error||(includeFields&&(!providerAvailable()||!worker||now-worker.heartbeat>=20_000));
  const queued=!unavailable&&now-row.updated_at>=60_000;
  if(queued&&row.next_at>=0)db.prepare('UPDATE games SET next_at=? WHERE id=?').run(-now,row.id);
  return Response.json({...snapshot(row,includeFields),queued,unavailable});
 },{signal:request.signal});
};
