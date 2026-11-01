import {writeDatabase} from '../db-write.mjs';
import {getComment,moderateComment} from '../comment-moderation.mjs';
import {run} from '../db.mjs';
import type {ManagementActionInput} from './types';
export async function commentsAction({form,action,admin,redirect,request}:ManagementActionInput){
 const bulk=action==='bulk-comments';
 const selections=bulk?form.getAll('selection').map(String):[JSON.stringify({id:Number(form.get('id')),version:form.has('version')?Number(form.get('version')):-1})];
 if(!bulk&&!form.has('version'))return new Response('Yorum sürümü eksik. Sayfayı yenileyin.',{status:409});
 if(!selections.length||selections.length>100)return new Response('1 ile 100 yorum seçin.',{status:400});
 let items;try{items=selections.map(value=>JSON.parse(value));}catch{return new Response('Geçersiz seçim.',{status:400});}
 if(items.some(item=>!item||!Number.isSafeInteger(item.id)||!item.id||!Number.isSafeInteger(item.version))||new Set(items.map(item=>item.id)).size!==items.length)return new Response('Geçersiz seçim.',{status:400});
 const state=action==='delete-comment'?'trash':String(form.get('status')||'');
 const note=String(form.get('note')||'').trim();
 if(note.length>2000)return new Response('Not en fazla 2000 karakter olabilir.',{status:400});
 if(state==='trash'&&form.get('confirm')!=='yes')return new Response('Çöp kutusuna taşımayı onaylayın.',{status:400});
 const result=await writeDatabase(()=>{
  for(const item of items){
   const row=getComment(item.id);
   if(!row)return {error:'Yorum bulunamadı.',status:404};
   if(row.version!==item.version)return {error:'Seçilen yorum değişti. Sayfayı yenileyin; hiçbir işlem uygulanmadı.',status:409};
   if(action==='comment-note'||action==='resolve-comment-reports'){
    if(action==='comment-note'&&!note)return {error:'Not yazın.',status:400};
    // Advance the same captured version for notes/report resolution too.
    run('INSERT INTO comment_moderation(comment_id,state,version) VALUES(?,?,1) ON CONFLICT(comment_id) DO UPDATE SET version=version+1',item.id,row.moderation_state);
    if(action==='resolve-comment-reports')run('UPDATE comment_reports SET resolved_at=? WHERE comment_id=? AND resolved_at IS NULL',Math.floor(Date.now()/1000),item.id);
    run('INSERT INTO comment_audit(comment_id,actor,operation,before_state,after_state,note,created_at) VALUES(?,?,?,?,?,?,?)',item.id,admin.username||'admin',action,row.moderation_state,row.moderation_state,note,Math.floor(Date.now()/1000));
   }else{
    const result=moderateComment(item.id,item.version,state,admin.username||'admin',note);if(result.error)return result;
   }
  }
  return {ok:true};
 },{signal:request.signal});
 if(result.error)return new Response(result.error,{status:result.status});
 const returnTo=String(form.get('return_to')||'/admin/yorumlar');
 const safe=/^\/admin\/yorumlar(?:\/[\d-]+)?(?:\?[^#]*)?$/.test(returnTo)?returnTo:'/admin/yorumlar';
 return redirect(safe,303);
}
