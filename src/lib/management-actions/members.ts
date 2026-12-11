import {one} from '../db.mjs';
import {roleVerification} from '../role-verification.mjs';
import {writeDatabase} from '../db-write.mjs';
import {retryDatabaseWrite} from '../database-admission.mjs';
import {withMemberWrite,checkMemberVersion} from '../member-identity.mjs';
import {contentErrorResponse} from '../content-history.mjs';
import {storeMemberAvatar} from '../member-avatar.mjs';
import {createMember,updateMember} from '../create-member.mjs';
import {saveGroup,deleteGroup,assignGroup} from '../member-groups.mjs';
import type {ManagementActionInput} from './types';

export async function membersAction({request,redirect,form,action,now,admin}:ManagementActionInput):Promise<Response | undefined>{
 if(action==='update-member'){
  const conflict=checkMemberVersion(Number(form.get('id')),form.get('version'));
  if(conflict)return contentErrorResponse(conflict);
  const roleChanged=()=>form.has('role')&&String(form.get('role'))!==one('SELECT role FROM members WHERE id=?',Number(form.get('id')))?.role;
  const roleError=roleChanged()?roleVerification(admin):null;
  if(roleError)return Response.json({...roleError,ok:false,message:roleError.error},{status:roleError.status});
  const file=form.get('avatar_file');
  // Only an uploaded, validated image can change this form's avatar assignment.
  form.delete('avatar_media_id');
  if(file&&typeof file!=='string'&&file.size){
   const stored=await storeMemberAvatar(file);
   if(stored.error)return new Response(stored.error,{status:stored.status});
   form.set('avatar_media_id',String(stored.id));
  }
  const result=await retryDatabaseWrite(()=>{const failure=roleChanged()?roleVerification(admin):null;return failure||updateMember(Object.fromEntries(form),{actor:'admin:'+admin.username,allowRoleChange:true});});
  if(result.error)return contentErrorResponse(result);
  let target:URL;try{target=new URL(String(form.get('return_to')||'/admin/uyeler'),request.url);}catch{target=new URL('/admin/uyeler',request.url);}
  const current=new URL(request.url);
  if(target.origin!==current.origin||target.pathname!=='/admin/uyeler')return redirect('/admin/uyeler?kaydedildi=1',303);
  target.searchParams.delete('duzenle');target.searchParams.set('kaydedildi','1');
  return redirect(target.pathname+target.search,303);
 }
 if(action==='create-member'){
  const result=await retryDatabaseWrite(()=>createMember(Object.fromEntries(form),now,'admin:'+admin.username));
  if(result.error)return contentErrorResponse(result);
  return redirect('/admin/uyeler?kaydedildi=1',303);
 }
 if(['save-member-group','delete-member-group','assign-member-group'].includes(action)){
  const result=action==='save-member-group'?await writeDatabase(()=>saveGroup(Object.fromEntries(form))):action==='delete-member-group'?(form.get('confirm')==='yes'?await writeDatabase(()=>deleteGroup(Number(form.get('id')))):{error:'Silme işlemini onaylayın.',status:400}):await retryDatabaseWrite(()=>withMemberWrite(Number(form.get('member_id')),form.get('version'),'admin:'+admin.username,'assign-group',()=>assignGroup(Number(form.get('member_id')),Number(form.get('group_id')))));
  if(result.error)return contentErrorResponse(result);
  return redirect(action==='assign-member-group'?'/admin/uyeler?kaydedildi=1':'/admin/uye-gruplari?kaydedildi=1',303);
 }
}
