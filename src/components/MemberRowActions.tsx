import {useEffect,useRef} from 'react';
import RowActionGroup from './RowActionGroup';
import {DropdownMenuItem} from './ui/dropdown-menu';

type Props={canDelete?:boolean;version:number;id:number;profileHref:string;name:string;csrf:string;groups:{id:number;name:string}[];assignedGroupId:number;transferMembers?:{id:number;display_name:string}[]};
export default function MemberRowActions({canDelete=false,version,id,profileHref,name,csrf,groups,assignedGroupId,transferMembers}:Props){
 const formId=`member-group-${id}`;
 const form=useRef<HTMLFormElement>(null),group=useRef<HTMLInputElement>(null);
 useEffect(()=>{
  const element=form.current;
  const complete=(event:Event)=>{
   const result=(event as CustomEvent).detail;
   if(result.ok)result.location=location.pathname+location.search;
  };
  element?.addEventListener('admin:result',complete);
  return ()=>element?.removeEventListener('admin:result',complete);
 },[]);
 const assign=(groupId:number)=>{
  if(!form.current||!group.current||form.current.dataset.adminPending||groupId===assignedGroupId)return;
  group.current.value=String(groupId);
  form.current.requestSubmit();
 };
 return <>
  <RowActionGroup canDelete={canDelete} label={'Üye işlemleri: '+name} moreLabel={'Diğer üye işlemleri: '+name}
   primary={<a href={profileHref} target="_blank" rel="noopener" aria-label={'Profili görüntüle: '+name}>Profil</a>}
   primaryFormId={formId}
   menuItems={<>
    <DropdownMenuItem render={<a href={'/admin/uyeler?duzenle='+id} data-member-edit data-member-id={id}/>}>Düzenle</DropdownMenuItem>
    <DropdownMenuItem render={<a href={'/admin/uye-kimligi/'+id}/>}>Kimlik değişiklik kaydı</DropdownMenuItem>
    {groups.map(item=><DropdownMenuItem key={item.id} disabled={item.id===assignedGroupId} onClick={()=>assign(item.id)}>{item.name} yap</DropdownMenuItem>)}
    <DropdownMenuItem disabled={!assignedGroupId} onClick={()=>assign(0)}>Otomatik rütbe</DropdownMenuItem>
   </>}
   csrf={csrf} deleteAction="delete-member" deleteLabel="Sil" resource={name} fields={{id,version}} transferMembers={transferMembers}/>
  <form ref={form} id={formId} action="/api/manage" method="post" hidden>
   <input type="hidden" name="csrf" value={csrf}/><input type="hidden" name="action" value="assign-member-group"/>
   <input type="hidden" name="member_id" value={id}/><input type="hidden" name="version" value={version}/><input ref={group} type="hidden" name="group_id" defaultValue={assignedGroupId}/>
  </form>
 </>;
}
