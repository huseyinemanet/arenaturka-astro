import {createManualGame} from '../../lib/games/manual.mjs';
import {providerAvailable} from '../../lib/games/igdb.mjs';
import {createHash,randomUUID} from 'node:crypto';
import type {APIRoute} from 'astro';
import {db} from '../../lib/db.mjs';
import {safeEqual} from '../../lib/core.mjs';
import {writeDatabase} from '../../lib/db-write.mjs';
import {putGame,allowCatalogGame} from '../../lib/games/repository.mjs';
import {localizedGenres} from '../../lib/game-card-presentation';
import {searchPrefix} from '../../lib/games/admin-search.mjs';

type SearchState={owner:string;expires:number;status:'pending'|'ready'|'error';results?:ReturnType<typeof import('../../lib/games/igdb.mjs').decodeGame>[]};
const failure=(error:string,status:number)=>Response.json({error},{status});
const searchOwner=(tokenHash:string)=>createHash('sha256').update('game-admin-search:').update(tokenHash).digest('hex');
function readSearch(id:string,tokenHash:string,now:number){
 if(!/^[0-9a-f-]{36}$/.test(id))return null;
 const row=db.prepare('SELECT value FROM settings WHERE key=?').get(searchPrefix+id);
 const search:SearchState|undefined=row&&JSON.parse(row.value);
 return search?.owner===searchOwner(tokenHash)&&search.expires>now?search:null;
}
type ResultMetadata={firstReleaseDate?:number|null;genres?:string[];platforms?:string[]};
function result(id:number,name:string,coverId:string,metadata:ResultMetadata){
 return {id,name,coverId,year:metadata.firstReleaseDate?new Date(metadata.firstReleaseDate*1000).getUTCFullYear():null,
  genres:localizedGenres(metadata.genres).slice(0,3),platforms:(metadata.platforms||[]).slice(0,3)};
}
function catalogResults(query:string){
 const pattern='%'+query.replace(/[\\%_]/g,'\\$&')+'%';
 return db.prepare(`SELECT g.id,g.name,g.cover_id,g.metadata FROM games g
  WHERE g.name LIKE ? ESCAPE '\\' OR EXISTS(
   SELECT 1 FROM game_aliases a WHERE a.game_id=g.id AND a.name LIKE ? ESCAPE '\\'
  ) ORDER BY g.name COLLATE NOCASE LIMIT 12`).all(pattern,pattern).map(row=>({
   ...result(row.id,row.name,row.cover_id,JSON.parse(row.metadata||'{}')),location:'/admin/oyunlar?oyun='+row.id,
  }));
}

export const GET:APIRoute=({locals,url})=>{
 if(!locals.admin)return failure('Oturum doğrulanamadı.',403);
 const search=readSearch(url.searchParams.get('id')||'',locals.admin.token_hash,Date.now());
 if(!search)return failure('Aramanın süresi doldu. Tekrar ara.',404);
 return Response.json({status:search.status,results:(search.results||[]).map(({id,name,coverId,metadata})=>result(id,name,coverId,metadata))});
};
export const POST:APIRoute=async({locals,request})=>{
 const admin=locals.admin;
 if(!admin||!safeEqual(request.headers.get('x-csrf-token')||'',admin.csrf))return failure('Oturum doğrulanamadı.',403);
 const data=await request.formData();
 const now=Date.now();
 return writeDatabase(()=>{
  if(data.get('operation')==='manual'){
   try{
    const id=createManualGame(db,{name:data.get('name'),url:data.get('url'),summary:data.get('summary'),note:data.get('note')||''},admin.username||'admin');
    return Response.json({location:'/admin/oyunlar?oyun='+id});
   }catch(error){if(error?.status===400)return failure(error.message,400);throw error;}
  }
  if(data.get('operation')==='import'){
   const search=readSearch(String(data.get('id')||''),admin.token_hash,now);
   const game=search?.status==='ready'&&search.results?.find(game=>game.id===Number(data.get('game')));
   if(!game)return failure('Oyun bulunamadı. Tekrar ara.',404);
   allowCatalogGame(db,game.id);
   const id=db.prepare('SELECT id FROM games WHERE igdb_id=?').get(game.id)?.id??putGame(db,game,now);
   return Response.json({location:'/admin/oyunlar?oyun='+id});
  }
  const query=String(data.get('query')||'').trim();
  if(data.get('operation')!=='search'||query.length<2||query.length>120)return failure('2–120 karakter arasında bir oyun adı yaz.',400);
  const worker=db.prepare('SELECT heartbeat FROM background_worker_state WHERE id=1').get();
  if(!providerAvailable()||!worker||now-worker.heartbeat>=20_000||db.prepare('SELECT auth_error FROM game_runtime WHERE id=1').get().auth_error){
   return Response.json({status:'ready',results:catalogResults(query),catalogOnly:true});
  }
  db.prepare("DELETE FROM settings WHERE key LIKE 'game_admin_search:%' AND json_extract(value,'$.expires')<=?").run(now);
  const owner=searchOwner(admin.token_hash);
  const existing=db.prepare(`SELECT key FROM settings WHERE key GLOB 'game_admin_search:*'
   AND json_extract(value,'$.owner')=? AND json_extract(value,'$.query')=?
   AND json_extract(value,'$.status') IN ('pending','ready') LIMIT 1`).get(owner,query);
  if(existing)return Response.json({id:existing.key.slice(searchPrefix.length)},{status:202});
  db.prepare(`DELETE FROM settings WHERE key GLOB 'game_admin_search:*'
   AND json_extract(value,'$.owner')=? AND json_extract(value,'$.status')='pending'`).run(owner);
  const pending=db.prepare("SELECT COUNT(*) n FROM settings WHERE key LIKE 'game_admin_search:%'").get().n;
  if(pending>=50)return failure('Arama kuyruğu dolu. Biraz sonra tekrar dene.',429);
  const id=randomUUID();
  db.prepare('INSERT INTO settings(key,value) VALUES(?,?)').run(searchPrefix+id,JSON.stringify({
   owner,query,status:'pending',expires:now+300_000,
  }));
  return Response.json({id},{status:202});
 },{signal:request.signal});
};
