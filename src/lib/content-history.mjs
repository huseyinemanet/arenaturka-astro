import {randomUUID} from 'node:crypto';
import {db,one,all,run} from './db.mjs';
export const conflictMessage='Bu içerik başka bir sekmede veya işlemde değişti. Yazdıkların bu sayfada duruyor. Güncel kaydı yeni sekmede açıp değişikliklerini karşılaştır.';
export const contentVersion=(kind,id)=>Number(one('SELECT version FROM content_versions WHERE kind=? AND entity_id=? AND deleted=0',kind,id)?.version||0);
/** @typedef {{version:number,actor:string,operation:string,changed_at:number,snapshot:string}} RevisionRow */
/** @typedef {{title:string,slug:string,content:string,status:string,excerpt?:string,tags?:number[],author_id?:number,category_id?:number,cover?:string|null,footer_visible?:number,layout?:string,menu_order?:number}} RevisionSnapshot */
/** @returns {(Omit<RevisionRow,'snapshot'> & {snapshot:RevisionSnapshot})[]} */
export function contentHistory(kind,id,{summaryOnly=false}={}){
 const snapshot=summaryOnly?"json_object('title',json_extract(snapshot,'$.title'),'slug',json_extract(snapshot,'$.slug'),'status',json_extract(snapshot,'$.status')) AS snapshot":'snapshot';
 const rows=/** @type {RevisionRow[]} */(all('SELECT version,actor,operation,changed_at,'+snapshot+' FROM content_revisions WHERE kind=? AND entity_id=? ORDER BY version DESC LIMIT 50',kind,id));
 return rows.map(row=>({...row,snapshot:JSON.parse(row.snapshot)}));
}
// The write reservation makes comparison, aggregate mutation and its automatic
// history snapshots one atomic operation across web, workers and older images.
export function withContentWrite(kind,id,expectedVersion,actor,operation,change){
 if(!['post','page'].includes(kind)||!Number.isSafeInteger(id)||id<0)return {error:'Geçersiz içerik.',status:400};
 db.exec('BEGIN IMMEDIATE');
 try{
  if(id){
   const current=contentVersion(kind,id);
   if(!current){db.exec('ROLLBACK');return {error:'İçerik bulunamadı.',status:404};}
   if(!Number.isSafeInteger(Number(expectedVersion))||Number(expectedVersion)<1||Number(expectedVersion)!==current){db.exec('ROLLBACK');return {error:conflictMessage,status:409,conflict:true};}
  }
  run('INSERT INTO content_write_context VALUES(1,?,?,?,?,?)',kind,id,randomUUID(),String(actor||'admin').slice(0,150),operation);
  const result=change();
  if(result?.error){db.exec('ROLLBACK');return result;}
  run('DELETE FROM content_write_context');
  const target=result?.id??id,version=contentVersion(kind,target);
  db.exec('COMMIT');return {...result,id:target,version};
 }catch(error){db.exec('ROLLBACK');throw error;}
}

export function contentErrorResponse(result){return result.conflict?Response.json({ok:false,conflict:true,message:result.error},{status:409}):new Response(result.error,{status:result.status});}

/** @returns {(Omit<RevisionRow,'snapshot'> & {snapshot:RevisionSnapshot})|null} */
export function contentRevision(kind,id,version){
 const row=/** @type {RevisionRow|undefined} */(one('SELECT version,actor,operation,changed_at,snapshot FROM content_revisions WHERE kind=? AND entity_id=? AND version=?',kind,id,version));
 return row?{...row,snapshot:JSON.parse(String(row.snapshot))}:null;
}
