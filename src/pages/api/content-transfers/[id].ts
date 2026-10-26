import type {APIRoute} from 'astro';
import {createReadStream} from 'node:fs';
import {Readable} from 'node:stream';
import {stat} from 'node:fs/promises';
import {DATA_DIR,db} from '../../../lib/db.mjs';
import {getTransfer,transferView,transferIssues,authorizeTransfer,readLimited,acceptChunk} from '../../../lib/content-transfers.mjs';
import {transferPath,UPLOAD_CHUNK} from '../../../lib/content-package.mjs';
export const GET:APIRoute=async({locals,params,url,request})=>{
 if(!locals.admin)return new Response('Yetkisiz',{status:403});
 const row=getTransfer(params.id);if(!row)return new Response('Aktarım bulunamadı',{status:404});
 if(!url.searchParams.has('download'))return Response.json({transfer:transferView(row),issues:transferIssues(row.id),chunks:row.status==='uploading'?db.prepare('SELECT offset,size,sha FROM content_transfer_chunks WHERE transfer_id=? ORDER BY offset').all(row.id):[]},{headers:{'Cache-Control':'private, no-store'}});
 if(row.direction!=='export'||row.status!=='ready')return new Response('Paket hazır değil veya süresi dolmuş.',{status:409});
 try{
  const path=transferPath(DATA_DIR,row.id),size=(await stat(path)).size;
  let start=0,end=size-1,status=200;const headers:Record<string,string>={'Content-Type':'application/octet-stream','Content-Disposition':`attachment; filename="${row.filename}"`,'Cache-Control':'private, no-store','Accept-Ranges':'bytes'};
  const range=request.headers.get('range');if(range){const m=/^bytes=(\d+)-(\d*)$/.exec(range);if(!m)return new Response(null,{status:416,headers:{'Content-Range':`bytes */${size}`}});start=Number(m[1]);end=m[2]?Math.min(Number(m[2]),size-1):size-1;if(!Number.isSafeInteger(start)||!Number.isSafeInteger(end)||start>end||start>=size)return new Response(null,{status:416,headers:{'Content-Range':`bytes */${size}`}});status=206;headers['Content-Range']=`bytes ${start}-${end}/${size}`;}
  headers['Content-Length']=String(end-start+1);return new Response(Readable.toWeb(createReadStream(path,{start,end})) as ReadableStream,{status,headers});
 }catch{return new Response('Paket dosyası artık kullanılabilir değil.',{status:410});}
};
export const PUT:APIRoute=async({locals,request,params})=>{
 try{authorizeTransfer(locals,request);const raw=request.headers.get('x-upload-offset')||'';if(!/^\d+$/.test(raw))throw new Error('Yükleme konumu geçersiz.');const bytes=await readLimited(request,UPLOAD_CHUNK),received=await acceptChunk(params.id,Number(raw),request.headers.get('x-chunk-sha256')||'',bytes);return Response.json({ok:true,received});}
 catch(error){return Response.json({ok:false,message:error.code?'Dosya parçası kaydedilemedi.':error.message||'Yükleme tamamlanamadı.'},{status:error.status||400});}
};
