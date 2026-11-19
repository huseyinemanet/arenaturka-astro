import type {APIRoute} from 'astro';
import {adminPage,adminListUrl} from '../../lib/admin-pagination.mjs';
import {renderAdminPagination} from '../../lib/admin-pagination-markup.mjs';
import {db} from '../../lib/db.mjs';
import {writeDatabase} from '../../lib/db-write.mjs';
import {safeEqual} from '../../lib/core.mjs';
import {providerAvailable} from '../../lib/games/igdb.mjs';
import {bulkPublicState,bulkTarget,bulkSizes,bulkSources,confirmBulkImport,readBulkImport,startBulkPreview} from '../../lib/games/bulk-import.mjs';

const bulkProviderAvailable=()=>process.env.ARENA_LOCAL_IGDB_BULK_AVAILABLE==='1'||providerAvailable();
const failure=(error:string,status:number)=>Response.json({error},{status});
export const GET:APIRoute=({locals,url})=>{
 if(!locals.admin)return failure('Oturum doğrulanamadı.',403);
 const runtime=db.prepare('SELECT auth_error,next_api_at FROM game_runtime WHERE id=1').get();
 const worker=db.prepare('SELECT heartbeat FROM background_worker_state WHERE id=1').get();
 const requestedPage=url.searchParams.get('sayfa');
 const job=bulkPublicState(db,readBulkImport(db),url.searchParams.get('adaylar')==='1');
 const total=job?.status==='ready'?job.eligible+job.review:0;
 const limit=25,page=adminPage(requestedPage,total,limit);
 const paging=requestedPage===null?{}:{page,limit,pagination:renderAdminPagination({
  total,limit,page,label:'Aktarılacak oyunların sayfaları',
  hrefForPage:number=>adminListUrl('/admin/oyunlar',{toplu:'1'},number),
 })};
 return Response.json({
  job,...paging,
  provider:bulkProviderAvailable(),worker:!!worker&&Date.now()-Number(worker.heartbeat)<20_000,
  authError:!!runtime?.auth_error,nextApiAt:Number(runtime?.next_api_at||0),
 },{headers:{'Cache-Control':'no-store'}});
};

export const POST:APIRoute=async({locals,request})=>{
 if(!locals.admin||!safeEqual(request.headers.get('x-csrf-token')||'',locals.admin.csrf))return failure('Oturum doğrulanamadı.',403);
 const payload=await request.json().catch(()=>null);
 if(!payload||!['preview','import'].includes(payload.operation))return failure('Geçersiz işlem.',400);
 if(payload.operation==='import'&&(!Array.isArray(payload.ids)||payload.ids.length>bulkTarget||
  payload.ids.some(id=>!Number.isSafeInteger(id)||id<=0)))return failure('Geçersiz oyun seçimi.',400);
 const source=payload.source??'popular',target=payload.target??bulkTarget;
 if(payload.operation==='preview'&&(!bulkSources.includes(source)||!bulkSizes.includes(target)))return failure('Geçersiz parti ayarı.',400);
 return writeDatabase(()=>{
  const state=readBulkImport(db);
  if(payload.operation==='import'){
   if(state?.status!=='ready'||state.id!==payload.id)return failure('Önizleme değişti. Listeyi yeniden aç.',409);
   const job=confirmBulkImport(db,state,[...new Set<number>(payload.ids)]);
   return job?Response.json({job:bulkPublicState(db,job)},{status:202}):failure('Yalnız listede eklenebilir oyunları seç.',400);
  }
  if(state?.status==='previewing'||state?.status==='importing')return failure('Devam eden toplu işlem var.',409);
  const worker=db.prepare('SELECT heartbeat FROM background_worker_state WHERE id=1').get();
  const runtime=db.prepare('SELECT auth_error FROM game_runtime WHERE id=1').get();
  if(!bulkProviderAvailable()||runtime?.auth_error||!worker||Date.now()-Number(worker.heartbeat)>=20_000)
   return failure('IGDB bağlantısı ve arka plan worker’ı gerekli.',503);
  return Response.json({job:bulkPublicState(db,startBulkPreview(db,{source,target}))},{status:202});
 },{signal:request.signal});
};
