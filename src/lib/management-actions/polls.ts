import {retryDatabaseWrite} from '../database-admission.mjs';
import {savePoll,changePoll} from '../polls.mjs';
import type {ManagementActionInput} from './types';

export async function pollsAction({redirect,form,action}:ManagementActionInput):Promise<Response | undefined>{
 if(action==='save-poll'){
  const result=await retryDatabaseWrite(()=>savePoll(Object.fromEntries(form)));if(result.error)return new Response(result.error,{status:result.status});
  return redirect('/admin/anketler/'+result.id+'?kaydedildi=1',303);
 }
 if(['copy-poll','close-poll','reopen-poll','trash-poll','restore-poll','delete-poll'].includes(action)){
  if(action==='delete-poll'&&form.get('confirm')!=='yes')return new Response('Silme işlemini onaylayın.',{status:400});
  const result=await retryDatabaseWrite(()=>changePoll(Number(form.get('id')),action));if(result.error)return new Response(result.error,{status:result.status});
  return redirect(action==='copy-poll'?'/admin/anketler/'+result.id+'?kaydedildi=1':'/admin/anketler'+(action==='restore-poll'?'?durum=draft':action==='delete-poll'?'?durum=trash':''),303);
 }
}
