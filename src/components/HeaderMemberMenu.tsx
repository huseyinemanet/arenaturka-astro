import {useEffect,useState} from 'react';
import {createPortal} from 'react-dom';
import {DropdownMenu,DropdownMenuTrigger,DropdownMenuContent,DropdownMenuItem,DropdownMenuSeparator} from './ui/dropdown-menu';
import {Avatar,AvatarImage,AvatarFallback} from './ui/avatar';
import {IconUserOutline12} from 'nucleo-ui-outline-12/components/IconUserOutline12';
import {IconGearOutline12} from 'nucleo-ui-outline-12/components/IconGearOutline12';
import {IconGridOutline12} from 'nucleo-ui-outline-12/components/IconGridOutline12';
import {IconArrowDoorOutOutline12} from 'nucleo-ui-outline-12/components/IconArrowDoorOutOutline12';
import {IconChevronDownOutline12} from 'nucleo-ui-outline-12/components/IconChevronDownOutline12';
import {NUCLEO_STROKE_WIDTH} from '../lib/nucleo-manifest.mjs';
type Props={name:string;avatar:string;profileHref:string;csrf:string;isAdmin:boolean;legacyAdmin?:boolean};
export default function HeaderMemberMenu(props:Props){
 const [hosts,setHosts]=useState<HTMLElement[]>([]);
 useEffect(()=>{setHosts([...document.querySelectorAll<HTMLElement>('[data-header-member-menu]')]);},[]);
 return hosts.map((host,index)=>createPortal(<MemberDropdown {...props} formId={`header-member-logout-${index}`}/>,host,String(index)));
}
function MemberDropdown({name,avatar,profileHref,csrf,isAdmin,legacyAdmin=false,formId}:Props & {formId:string}){
 return <>
  <DropdownMenu>
   <DropdownMenuTrigger aria-label={`${name} hesap menüsü`} render={<button type="button" className="member-entry member-menu-trigger"/>}>
    <Avatar className="size-6"><AvatarImage src={avatar} alt=""/><AvatarFallback>{name.slice(0,2).toLocaleUpperCase('tr')}</AvatarFallback></Avatar><span className="member-entry-name">{name}</span><IconChevronDownOutline12 className="member-menu-chevron" strokeWidth={NUCLEO_STROKE_WIDTH} aria-hidden="true" data-nucleo="chevron-down" data-icon-family="ui-outline-12"/>
   </DropdownMenuTrigger>
   <DropdownMenuContent align="end" sideOffset={8} className="header-member-popup w-56">
    <div className="member-menu-identity flex items-center gap-2 px-2 py-2"><Avatar><AvatarImage src={avatar} alt=""/><AvatarFallback>{name.slice(0,2).toLocaleUpperCase('tr')}</AvatarFallback></Avatar><span className="truncate text-sm font-medium">{name}</span></div>
    <DropdownMenuSeparator/>
    {!legacyAdmin&&<DropdownMenuItem render={<a href={profileHref}/>}><IconUserOutline12 strokeWidth={NUCLEO_STROKE_WIDTH} aria-hidden="true" data-nucleo="users" data-icon-family="ui-outline-12"/><span>Profilim</span></DropdownMenuItem>}
    <DropdownMenuItem render={<a href={legacyAdmin?'/admin/ayarlar':'/hesabim'}/>}><IconGearOutline12 strokeWidth={NUCLEO_STROKE_WIDTH} aria-hidden="true" data-nucleo="settings" data-icon-family="ui-outline-12"/><span>{legacyAdmin?'Site ayarları':'Hesabım'}</span></DropdownMenuItem>
    {isAdmin&&<DropdownMenuItem render={<a href="/admin"/>}><IconGridOutline12 strokeWidth={NUCLEO_STROKE_WIDTH} aria-hidden="true" data-nucleo="grid" data-icon-family="ui-outline-12"/><span>Yönetim</span></DropdownMenuItem>}
    <DropdownMenuSeparator/>
    <DropdownMenuItem render={<button type="submit" form={formId}/>}><IconArrowDoorOutOutline12 strokeWidth={NUCLEO_STROKE_WIDTH} aria-hidden="true" data-nucleo="logout" data-icon-family="ui-outline-12"/><span>Çıkış</span></DropdownMenuItem>
   </DropdownMenuContent>
  </DropdownMenu>
  <form id={formId} method="post" action={legacyAdmin?'/api/manage':'/auth/logout'} hidden><input type="hidden" name="csrf" value={csrf}/>{legacyAdmin&&<input type="hidden" name="action" value="logout"/>}</form>
 </>;
}
