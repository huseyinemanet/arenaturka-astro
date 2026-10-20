import {storeMemberAvatar} from '../member-avatar.mjs';
import {createMember,updateMember} from '../create-member.mjs';
import {saveGroup,deleteGroup,assignGroup} from '../member-groups.mjs';
import type {ManagementActionInput} from './types';

export async function membersAction({request,redirect,form,action,now}:ManagementActionInput):Promise<Response | undefined>{
 if(action==='update-member'){
  const file=form.get('avatar_file');
  // Only an uploaded, validated image can change this form's avatar assignment.
  form.delete('avatar_media_id');
  if(file&&typeof file!=='string'&&file.size){
   const stored=await storeMemberAvatar(file);
   if(stored.error)return new Response(stored.error,{status:stored.status});
   form.set('avatar_media_id',String(stored.id));
  }
  const result=updateMember(Object.fromEntries(form));
  if(result.error)return new Response(result.error,{status:result.status});
  let target:URL;try{target=new URL(String(form.get('return_to')||'/admin/uyeler'),request.url);}catch{target=new URL('/admin/uyeler',request.url);}
  const current=new URL(request.url);
  if(target.origin!==current.origin||target.pathname!=='/admin/uyeler')return redirect('/admin/uyeler?kaydedildi=1',303);
  target.searchParams.delete('duzenle');target.searchParams.set('kaydedildi','1');
  return redirect(target.pathname+target.search,303);
 }
 if(action==='create-member'){
  const result=createMember(Object.fromEntries(form),now);
  if(result.error)return new Response(result.error,{status:result.status});
  return redirect('/admin/uyeler?kaydedildi=1',303);
 }
 if(['save-member-group','delete-member-group','assign-member-group'].includes(action)){
  const result=action==='save-member-group'?saveGroup(Object.fromEntries(form)):action==='delete-member-group'?(form.get('confirm')==='yes'?deleteGroup(Number(form.get('id'))):{error:'Silme işlemini onaylayın.',status:400}):assignGroup(Number(form.get('member_id')),Number(form.get('group_id')));
  if(result.error)return new Response(result.error,{status:result.status});
  return redirect(action==='assign-member-group'?'/admin/uyeler?kaydedildi=1':'/admin/uye-gruplari?kaydedildi=1',303);
 }
}
