import {writingText,writingMarkup} from './writing-style.mjs';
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
export function withContentWrite(kind,id,expectedVersion,actor,operation,change,{transaction=true}={}){
 if(!['post','page'].includes(kind)||!Number.isSafeInteger(id)||id<0)return {error:'Geçersiz içerik.',status:400};
 if(!transaction&&!db.isTransaction)throw new Error('An outer transaction is required');
 const begin=transaction?'BEGIN IMMEDIATE':'SAVEPOINT content_item_write',commit=transaction?'COMMIT':'RELEASE content_item_write';
 const rollback=()=>{db.exec(transaction?'ROLLBACK':'ROLLBACK TO content_item_write');if(!transaction)db.exec('RELEASE content_item_write');};
 db.exec(begin);
 try{
  if(id){
   const current=contentVersion(kind,id);
   if(!current){rollback();return {error:'İçerik bulunamadı.',status:404};}
   if(!Number.isSafeInteger(Number(expectedVersion))||Number(expectedVersion)<1||Number(expectedVersion)!==current){rollback();return {error:conflictMessage,status:409,conflict:true};}
  }
  run('INSERT INTO content_write_context VALUES(1,?,?,?,?,?)',kind,id,randomUUID(),String(actor||'admin').slice(0,150),operation);
  const result=change();
  if(result?.error){rollback();return result;}
  const savedId=result?.id??id,table=kind==='post'?'posts':'pages';
  const saved=one('SELECT * FROM '+table+' WHERE id=?',savedId);
  if(saved){
   const fields=kind==='post'?['title','content','excerpt','search_text']:['title','content'];
   const changed=fields.map(key=>[key,key==='content'?writingMarkup(saved[key]):writingText(saved[key])]).filter(([key,value])=>value!==saved[key]);
   if(changed.length)run('UPDATE '+table+' SET '+changed.map(([key])=>key+'=?').join(',')+' WHERE id=?',...changed.map(([,value])=>value),savedId);
  }
  run('DELETE FROM content_write_context');
  const target=result?.id??id,version=contentVersion(kind,target);
  db.exec(commit);return {...result,id:target,version};
 }catch(error){rollback();throw error;}
}

export function contentErrorResponse(result){return result.conflict?Response.json({ok:false,conflict:true,message:result.error},{status:409}):new Response(result.error,{status:result.status});}

/** @returns {(Omit<RevisionRow,'snapshot'> & {snapshot:RevisionSnapshot})|null} */
export function contentRevision(kind,id,version){
 const row=/** @type {RevisionRow|undefined} */(one('SELECT version,actor,operation,changed_at,snapshot FROM content_revisions WHERE kind=? AND entity_id=? AND version=?',kind,id,version));
 return row?{...row,snapshot:JSON.parse(String(row.snapshot))}:null;
}
