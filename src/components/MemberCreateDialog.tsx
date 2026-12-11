import {roles} from '../lib/roles.mjs';
import {readAdminResult,navigateAdminResult,adminFailure} from '../lib/admin-actions';
import {notifyAdmin} from '../lib/admin-toast';
import {useEffect,useRef,useState} from 'react';
import {Dialog,DialogTrigger,DialogContent,DialogHeader,DialogTitle,DialogDescription,DialogFooter,DialogClose} from './ui/dialog';
import {Badge} from './ui/badge';
import {Avatar,AvatarImage,AvatarFallback} from './ui/avatar';
import {Button} from './ui/button';
import {Input} from './ui/input';
import {Label} from './ui/label';
import {NativeSelect,NativeSelectOption} from './ui/native-select';
import type {MemberEditorRecord} from '../lib/member-editor-data';
import {Accordion,AccordionItem,AccordionTrigger,AccordionContent} from './ui/accordion';
import {NUCLEO_STROKE_WIDTH} from '../lib/nucleo-manifest.mjs';
import {IconCameraOutline12} from 'nucleo-ui-outline-12/components/IconCameraOutline12';
import {IconPlusOutline12} from 'nucleo-ui-outline-12/components/IconPlusOutline12';

type MemberRecord=MemberEditorRecord & {avatar_url:string};
type Props={csrf:string;groups:{id:number;name:string}[];members:MemberRecord[];initialMember?:MemberRecord|null;returnTo:string};
export default function MemberCreateDialog({csrf,groups,members,initialMember,returnTo}:Props){
 const [open,setOpen]=useState(!!initialMember),[member,setMember]=useState<MemberRecord|null>(initialMember||null);
 const [avatarPreview,setAvatarPreview]=useState<string|null>(null),[avatarError,setAvatarError]=useState('');
 const avatarInput=useRef<HTMLInputElement>(null);
 const resetAvatar=()=>{setAvatarPreview(null);setAvatarError('');if(avatarInput.current)avatarInput.current.value='';};
 useEffect(()=>()=>{if(avatarPreview)URL.revokeObjectURL(avatarPreview);},[avatarPreview]);
 const returnFocus=useRef<HTMLElement|null>(null);
 const [sections,setSections]=useState<string[]>(['profile']),[conflict,setConflict]=useState(false);
 const [saving,setSaving]=useState(false);
 useEffect(()=>{
  const edit=(event:MouseEvent)=>{
   if(event.button!==0||event.metaKey||event.ctrlKey||event.shiftKey||event.altKey||!(event.target instanceof Element))return;
   const target=event.target.closest<HTMLElement>('[data-member-edit]');
   const found=target&&members.find(item=>item.id===Number(target.dataset.memberId));
   if(!target||!found)return;
   event.preventDefault();setConflict(false);resetAvatar();returnFocus.current=document.getElementById(`member-group-${found.id}`)?.closest('td')?.querySelector<HTMLElement>('button[aria-haspopup="menu"]')||null;setMember(found);setSections(['profile']);setOpen(true);
  };
  document.addEventListener('click',edit);return()=>document.removeEventListener('click',edit);
 },[members]);
 const changeOpen=(next:boolean)=>{setOpen(next);if(!next)resetAvatar();if(!next&&initialMember){const url=new URL(location.href);url.searchParams.delete('duzenle');history.replaceState(history.state,'',url);}};
 const profileFields=<>
  <div className="grid gap-2"><Label htmlFor="create-member-name">Görünen ad <span aria-hidden="true">*</span></Label><Input id="create-member-name" name="display_name" defaultValue={member?.display_name||''} required maxLength={60} autoComplete="off" placeholder="Sitede görünecek ad"/></div>
  <div className="grid gap-2"><Label htmlFor="create-member-login">Kullanıcı adı <span aria-hidden="true">*</span></Label><Input id="create-member-login" name="login" required defaultValue={member?.login||''} minLength={member?undefined:3} maxLength={member?undefined:40} pattern={member?undefined:"[a-zA-Z0-9][a-zA-Z0-9._\\-]{2,39}"} autoComplete="off" aria-describedby="create-member-login-help" placeholder="Örn. oyuncu_01"/><p id="create-member-login-help" className="text-sm text-muted-foreground">3–40 karakter. Harf, rakam, nokta, tire veya alt çizgi.</p></div>
  <div className="grid gap-2"><Label htmlFor="create-member-email">E-posta {!member&&<span aria-hidden="true">*</span>}</Label><Input id="create-member-email" name="email" defaultValue={member?.email||''} type="email" required={!member} maxLength={254} autoComplete="off" aria-describedby="create-member-email-help" placeholder="ornek@eposta.com"/><p id="create-member-email-help" className="text-sm text-muted-foreground">Yalnız yönetimde görünür.{member?' Adres değişirse oturumlar ve Google bağlantısı kaldırılır. E-posta/parola girişi için yeni adresin doğrulanması gerekir.':'Üye, Google ile giriş yapabilir veya “Parolamı unuttum” ile e-postasını doğrulayıp parola oluşturabilir.'}</p></div>
 </>;
 const groupField=<div className="grid gap-2"><Label htmlFor="create-member-group">Üye grubu</Label><NativeSelect id="create-member-group" name="group_id" defaultValue={String(member?.assigned_group_id||0)} aria-describedby="create-member-group-help"><NativeSelectOption value="0">Otomatik rütbe</NativeSelectOption>{groups.map(group=><NativeSelectOption key={group.id} value={group.id}>{group.name}</NativeSelectOption>)}</NativeSelect><p id="create-member-group-help" className="text-sm text-muted-foreground">Otomatik rütbe, üyenin yayınlanan haberleri ve onaylı yorumlarına göre belirlenir.</p></div>;
 return <Dialog open={open} onOpenChange={changeOpen}>
  <DialogTrigger onClick={event=>{returnFocus.current=event.currentTarget;resetAvatar();setConflict(false);setMember(null);setSections(['profile']);}} render={<Button type="button"/>}><IconPlusOutline12 aria-hidden="true"/>Yeni Üye Ekle</DialogTrigger>
  <DialogContent finalFocus={returnFocus} className="flex max-h-[calc(100dvh-2rem)] flex-col gap-0 overflow-hidden p-0 sm:max-w-lg">
   <DialogHeader className="shrink-0 p-4 pr-12"><DialogTitle>{member?'Üyeyi düzenle':'Yeni Üye Ekle'}</DialogTitle><DialogDescription>{member?'Üye bilgilerini güncelle ve değişiklikleri kaydet.':'Yeni bir topluluk üyesi oluştur.'}</DialogDescription></DialogHeader>
   <form onSubmit={async event=>{
     event.preventDefault();if(saving)return;const form=event.currentTarget;setSaving(true);
     try{
      const response=await fetch(form.getAttribute('action')!,{method:'POST',body:new FormData(form),headers:{Accept:'application/json'},signal:AbortSignal.timeout(75000)});
      const result=await readAdminResult(response);
      if(!result.ok){if(result.conflict)setConflict(true);notifyAdmin(result.message,'error');return;}
      navigateAdminResult(result);
     }catch(error){notifyAdmin(adminFailure(error),'error');}
     finally{setSaving(false);}
    }} key={member?.id||'new'} action="/api/manage" method="post" encType="multipart/form-data" className="flex min-h-0 flex-col" aria-busy={saving} onInvalidCapture={event=>{
     const field=event.target as HTMLInputElement;
     const section=field.closest<HTMLElement>('[data-member-section]')?.dataset.memberSection;
     if(section&&!sections.includes(section)){
      event.preventDefault();setSections(current=>[...current,section]);
      requestAnimationFrame(()=>{field.focus();field.reportValidity();});
     }
    }}>
    <input type="hidden" name="csrf" value={csrf}/><input type="hidden" name="action" value={member?"update-member":"create-member"}/><input type="hidden" name="id" value={member?.id||""}/><input type="hidden" name="version" value={member?.identity_version||""}/><input type="hidden" name="return_to" value={returnTo}/>
    <div className="min-h-0 overflow-y-auto overscroll-contain px-4 pb-4">
     {conflict&&<p role="alert" className="mb-4 text-sm text-destructive">Bu üyenin bilgileri değişti. Yazdıkların bu formda korunuyor. <a className="underline" href={'/admin/uyeler?duzenle='+member?.id} target="_blank" rel="noopener">Güncel kaydı yeni sekmede aç</a>.</p>}
     {member?<>
      <div className="flex min-w-0 items-center justify-between gap-3 rounded-lg bg-muted/50 p-3">
       <div className="flex min-w-0 flex-1 items-center gap-3"><Button type="button" variant="ghost" className="group/avatar relative size-10 shrink-0 rounded-full p-0" aria-label="Avatarı değiştir" title="Avatarı değiştir" onClick={()=>avatarInput.current?.click()}><Avatar className="size-10"><AvatarImage src={avatarPreview||member.avatar_url} alt=""/><AvatarFallback>{member.display_name.slice(0,2).toLocaleUpperCase('tr')}</AvatarFallback></Avatar><span data-slot="member-avatar-overlay" aria-hidden="true" className="pointer-events-none absolute inset-0 flex items-center justify-center rounded-full bg-black/50 text-white opacity-0 transition-opacity group-hover/avatar:opacity-100 group-focus-visible/avatar:opacity-100 motion-reduce:transition-none"><IconCameraOutline12 strokeWidth={NUCLEO_STROKE_WIDTH} className="size-4"/></span></Button>
       <input key={member.id} ref={avatarInput} type="file" name="avatar_file" accept="image/png,image/jpeg,image/webp,image/gif,image/avif" aria-label="Avatar görseli" hidden onChange={event=>{
        const file=event.currentTarget.files?.[0];if(!file)return;
        if(file.size>2*1024*1024||!['image/png','image/jpeg','image/webp','image/gif','image/avif'].includes(file.type)){
         setAvatarError('PNG, JPG, WebP, GIF veya AVIF biçiminde, en fazla 2 MB bir görsel seç.');setAvatarPreview(null);event.currentTarget.value='';return;
        }
        setAvatarError('');setAvatarPreview(URL.createObjectURL(file));
       }}/>
       <div className="min-w-0"><p className="truncate font-medium">{member.display_name}</p><p className="truncate text-sm text-muted-foreground">@{member.login}</p></div></div>
       <Badge variant="secondary">{member.source_active===1?'Aktif hesap':'Kapalı hesap'}</Badge>
      </div>
      {avatarError&&<p role="alert" className="mt-2 text-sm text-destructive">{avatarError}</p>}
      {avatarPreview&&<div className="mt-2 flex items-center justify-between gap-2 text-xs text-muted-foreground" role="status"><span>Yeni avatar kaydedince uygulanır.</span><Button type="button" variant="ghost" size="sm" onClick={resetAvatar}>Seçimi geri al</Button></div>}
      <Accordion value={sections} onValueChange={setSections} multiple key={member.id}>
       <AccordionItem value="profile" data-member-section="profile"><AccordionTrigger>Profil bilgileri</AccordionTrigger><AccordionContent>{profileFields}</AccordionContent></AccordionItem>
       <AccordionItem value="group" data-member-section="group"><AccordionTrigger><span>Üye grubu{' '}<span className="ml-2 font-normal text-muted-foreground">{member.group_name||'Otomatik rütbe'}</span></span></AccordionTrigger><AccordionContent>{groupField}</AccordionContent></AccordionItem>
       <AccordionItem value="account"><AccordionTrigger>Hesap ve giriş bilgileri</AccordionTrigger><AccordionContent>
        <dl className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)] gap-x-4 gap-y-3 text-sm [&_dd]:m-0 [&_dd]:break-words [&_dd]:text-right [&_dt]:text-muted-foreground">
         <dt><Label htmlFor="member-role">Yetki</Label></dt><dd><NativeSelect id="member-role" name="role" defaultValue={member.role}>{Object.entries(roles).map(([value,label])=><NativeSelectOption key={value} value={value}>{label}</NativeSelectOption>)}</NativeSelect></dd>
         <dt>Kayıt tarihi</dt><dd>{new Intl.DateTimeFormat('tr-TR',{dateStyle:'medium',timeZone:'Europe/Istanbul'}).format(new Date(member.registered_at*1000))}</dd>
         <dt>Google hesabı</dt><dd>{member.google_linked?'Bağlı':'Bağlı değil'}</dd>
         <dt>E-posta / parola</dt><dd>{member.password_enabled?'Doğrulanmış':'Kurulmamış'}</dd>
         <dt>Aktif oturum</dt><dd>{member.active_sessions}</dd>
         <dt>Bekleyen hesap işlemi</dt><dd>{member.pending_actions?'Var':'Yok'}</dd>
        </dl>
        <p className="text-sm text-muted-foreground">Yetki değişikliği için son 10 dakika içinde doğrulama gerekir. <a className="underline" href="/admin/dogrula?yenile=1" target="_blank" rel="noopener">Yeni sekmede doğrula</a>. Grup ve rütbe yönetim yetkisi vermez.</p>
        <p className="text-sm"><a href={'/admin/uye-kimligi/'+member.id} target="_blank" rel="noopener" className="underline">Kimlik değişiklik kaydını aç</a></p>
        <p className="text-sm text-muted-foreground">Parola ve bağlı hesap işlemleri üyenin Hesabım ekranından yönetilir.</p>
       </AccordionContent></AccordionItem>
      </Accordion>
     </>:<div className="grid gap-4">{profileFields}{groupField}</div>}
    </div>
    <DialogFooter className="mx-0 mb-0 shrink-0"><DialogClose render={<Button variant="outline" type="button"/>}>Vazgeç</DialogClose><Button type="submit" disabled={saving}>{saving?'Kaydediliyor…':member?'Değişiklikleri kaydet':'Üye ekle'}</Button></DialogFooter>
   </form>
  </DialogContent>
 </Dialog>;
}
