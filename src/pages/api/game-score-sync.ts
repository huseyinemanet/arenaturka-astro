import type {APIRoute} from 'astro';
import {db} from '../../lib/db.mjs';
import {writeDatabase} from '../../lib/db-write.mjs';
import {safeEqual} from '../../lib/core.mjs';
import {providerAvailable} from '../../lib/games/igdb.mjs';
import {readScoreSync,startScoreSync} from '../../lib/games/score-sync.mjs';

const failure=(error:string,status:number)=>Response.json({error},{status});
function availability(){
 const provider=process.env.ARENA_LOCAL_IGDB_BULK_AVAILABLE==='1'||providerAvailable();
 const worker=db.prepare('SELECT heartbeat FROM background_worker_state WHERE id=1').get();
 const runtime=db.prepare('SELECT auth_error,next_api_at FROM game_runtime WHERE id=1').get();
 return {available:provider&&!!worker&&Date.now()-Number(worker.heartbeat)<20_000&&!runtime?.auth_error,
  waiting:Number(runtime?.next_api_at||0)>Date.now()+3000};
}

export const GET:APIRoute=({locals})=>{
 if(!locals.admin)return failure('Oturum doğrulanamadı.',403);
 return Response.json({job:readScoreSync(db),...availability()},{headers:{'Cache-Control':'no-store'}});
};

export const POST:APIRoute=({locals,request})=>{
 if(!locals.admin||!safeEqual(request.headers.get('x-csrf-token')||'',locals.admin.csrf))return failure('Oturum doğrulanamadı.',403);
 return writeDatabase(()=>{
  const current=readScoreSync(db);
  if(current?.status==='running')return Response.json({job:current},{status:202});
  if(!availability().available)return failure('IGDB bağlantısı ve arka plan worker’ı gerekli.',503);
  return Response.json({job:startScoreSync(db)},{status:202});
 },{signal:request.signal});
};
