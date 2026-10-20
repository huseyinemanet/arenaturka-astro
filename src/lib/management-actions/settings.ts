import {retryDatabaseWrite} from '../database-admission.mjs';
import {submitSettings,settingsSection} from '../site-settings.mjs';
import type {ManagementActionInput} from './types';

export async function settingsAction({redirect,form,admin,action}:ManagementActionInput):Promise<Response | undefined>{
 if(action==='save-settings'){
  const section=settingsSection(String(form.get('settings_section')||''));
  if(!section)return new Response('Geçersiz ayar bölümü',{status:400});
  const result=await retryDatabaseWrite(()=>submitSettings(form,admin,section.id));
  if(result.error)return Response.json(result,{status:result.status});
  return redirect(section.path+'?kaydedildi=1',303);
 }
}
