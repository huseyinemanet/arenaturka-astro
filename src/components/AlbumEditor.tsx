import {useEffect,useRef,useState} from 'react';
import {Button} from './ui/button';
import {Attachment,AttachmentMedia,AttachmentContent,AttachmentTitle,AttachmentActions,AttachmentAction} from './ui/attachment';
import {IconXmarkOutline12} from 'nucleo-ui-outline-12/components/IconXmarkOutline12';
import {NUCLEO_STROKE_WIDTH} from '../lib/nucleo-manifest.mjs';
import {Input} from './ui/input';
import {Separator} from './ui/separator';
import {Label} from './ui/label';
import {Dialog,DialogContent,DialogHeader,DialogTitle,DialogDescription,DialogFooter} from './ui/dialog';
import type {Album} from '../lib/album-types';
import type {MediaItem} from '../lib/render-models';
import {readAdminResult,navigateAdminResult,adminFailure} from '../lib/admin-actions';
import {initUnsavedNavigation} from '../lib/unsaved-navigation';
import {confirmDestructiveAction} from '../lib/admin-confirm';
export default function AlbumEditor({canDelete=false,album,csrf}:{canDelete?:boolean;album:Album|null;csrf:string}){
 const [name,setName]=useState(album?.name||''),[items,setItems]=useState<MediaItem[]>(album?.items||[]),[busy,setBusy]=useState(false),[error,setError]=useState(''),[conflict,setConflict]=useState(false),[confirm,setConfirm]=useState(false),[ready,setReady]=useState(false);
 const [draggedId,setDraggedId]=useState<number|null>(null),[dropTarget,setDropTarget]=useState<number|null>(null),[announcement,setAnnouncement]=useState('');
 const drag=useRef<number|null>(null),dirty=useRef(false),leaving=useRef(false),saving=useRef(false);
 dirty.current=name!==(album?.name||'')||JSON.stringify(items.map(i=>i.id))!==JSON.stringify((album?.items||[]).map(i=>i.id));
 useEffect(()=>{setReady(true);const receive=(e:Event)=>setItems((e as CustomEvent<MediaItem[]>).detail);document.addEventListener('arena-album-media-selected',receive);return ()=>document.removeEventListener('arena-album-media-selected',receive);},[]);
 useEffect(()=>{initUnsavedNavigation({isDirty:()=>dirty.current||saving.current,isLeaving:()=>leaving.current,allowLeave:()=>{leaving.current=true;}});const restore=(event:PageTransitionEvent)=>{if(event.persisted){leaving.current=false;saving.current=false;setBusy(false);}};window.addEventListener('pageshow',restore);return ()=>window.removeEventListener('pageshow',restore);},[]);
 const resetDrag=()=>{drag.current=null;setDraggedId(null);setDropTarget(null);};
 const move=(from:number,to:number)=>{if(busy||from<0||to<0||from>=items.length||to>=items.length||from===to)return;setItems(current=>{const next=[...current];const [item]=next.splice(from,1);next.splice(to,0,item);return next;});setAnnouncement(`${items[from].title||items[from].name}, ${to+1}. sıraya taşındı.`);};
 const remove=async(index:number)=>{
  if(busy||!ready)return;
  const item=items[index],next=items[index+1]||items[index-1];
  if(!item)return;
  const accepted=await confirmDestructiveAction({title:'Görsel albümden çıkarılsın mı?',description:`“${item.title||item.name}” albümden çıkarılacak. Görsel medya kütüphanesinde kalır. Değişiklik Kaydet'e bastığında uygulanır.`,actionLabel:'Albümden çıkar'});
  if(!accepted)return;
  setItems(current=>current.filter(i=>i.id!==item.id));setAnnouncement(`${item.title||item.name} albümden çıkarıldı.`);
  requestAnimationFrame(()=>document.querySelector<HTMLElement>(next?`[data-album-media-id="${next.id}"]`:'.album-add-images')?.focus());
 };
 const save=async(remove=false)=>{
  if(saving.current)return;saving.current=true;setBusy(true);setError('');setConfirm(false);
  try{
   const data=new FormData();Object.entries({csrf,action:remove?'delete-album':'save-album',id:album?.id||'',version:String(album?.version||0),name,media_ids:JSON.stringify(items.map(i=>i.id)),confirm:'yes'}).forEach(([key,value])=>data.set(key,value));
   const response=await fetch('/api/manage',{method:'POST',body:data,headers:{Accept:'application/json'},signal:AbortSignal.timeout(30000)});const result=await readAdminResult(response);
   if(!result.ok){setConflict(!!result.conflict);throw new Error(result.message);}
   if(!result.location?.startsWith('/admin/medya/albumler'))throw new Error('Kayıt doğrulanamadı.');leaving.current=true;navigateAdminResult(result);
  }catch(cause){setError(adminFailure(cause));saving.current=false;setBusy(false);}
 };
 const usage=album?.usage||[];
 return <div className="album-editor">
  <div className="album-editor-toolbar sticky top-0 z-30 flex flex-wrap items-center justify-between gap-3 bg-white"><h1>{album?'Albümü düzenle':'Albüm oluştur'}</h1><div className="flex flex-wrap items-center gap-3">{album&&canDelete&&<Button type="button" variant="secondary" disabled={busy||!ready||usage.length>0} onClick={()=>setConfirm(true)}>Albümü sil</Button>}<Button type="submit" form="album-editor-form" disabled={busy||!ready||!name.trim()||items.length>200}>{busy?'Kaydediliyor…':'Kaydet'}</Button></div></div>
  {error&&<div role="alert" className="panel p-4 mb-4">{error}</div>}
  {conflict&&<p className="mb-4">Yazdıkların korunuyor. <a className="text-link" href={location.pathname} target="_blank" rel="noopener">Güncel albümü yeni sekmede aç</a></p>}
  <form id="album-editor-form" data-field-feedback-ready="true" className="p-5 grid gap-5" onSubmit={event=>{event.preventDefault();void save();}} aria-busy={busy}>
   <fieldset disabled={busy||!ready} className="grid gap-5 border-0 p-0 m-0 min-w-0"><div className="album-editor-fields"><div className="grid gap-2 min-w-0"><Label className="album-name-label w-full justify-start justify-self-start text-left" htmlFor="album-name">Albüm adı</Label><Input id="album-name" name="name" value={name} required maxLength={150} onChange={e=>setName(e.target.value)}/></div>
   <div className="album-image-controls flex flex-col items-start gap-2 min-w-0"><span className="small muted">{items.length} / 200 fotoğraf · İlk fotoğraf albüm kapağıdır.</span><Button className="album-add-images" type="button" variant="outline" onClick={()=>document.dispatchEvent(new CustomEvent('arena-pick-album-images',{detail:items}))}>Görsel ekle / Yeni görsel yükle</Button></div></div>
   {items.length>200&&<p role="alert">En fazla 200 fotoğraf seçebilirsin.</p>}
   <p id="album-order-help" className="sr-only">Kartları sürükleyerek sırala. Klavyeyle kartı seçip yukarı ve aşağı ok tuşlarını kullan. Değişiklikler Kaydet ile uygulanır.</p>
   <p role="status" aria-live="polite" aria-atomic="true" className="sr-only">{announcement}</p>
   <ol className="media-grid album-editor-items" aria-label="Albüm görselleri">{items.map((item,index)=><li key={item.id} className="album-editor-row" data-album-media-id={item.id} data-dragging={draggedId===item.id||undefined} data-drop-target={dropTarget===item.id&&draggedId!==item.id||undefined} draggable={!busy&&ready} tabIndex={busy||!ready?-1:0} aria-label={`${index+1}. ${item.title||item.name}`} aria-describedby="album-order-help" aria-keyshortcuts="ArrowUp ArrowDown"
    onKeyDown={event=>{if(event.target===event.currentTarget&&(event.key==='ArrowUp'||event.key==='ArrowDown')){event.preventDefault();move(index,index+(event.key==='ArrowUp'?-1:1));}}}
    onDragStart={event=>{if(busy||!ready||(event.target instanceof Element&&event.target.closest('button'))){event.preventDefault();return;}drag.current=item.id;setDraggedId(item.id);event.dataTransfer.effectAllowed='move';event.dataTransfer.setData('text/plain',String(item.id));}}
    onDragOver={event=>{if(drag.current!==null&&!busy){event.preventDefault();event.dataTransfer.dropEffect='move';setDropTarget(item.id);}}}
    onDragLeave={event=>{if(!(event.relatedTarget instanceof Node)||!event.currentTarget.contains(event.relatedTarget))setDropTarget(null);}}
    onDrop={event=>{if(drag.current===null)return;event.preventDefault();move(items.findIndex(i=>i.id===drag.current),index);resetDrag();}}
    onDragEnd={resetDrag}>
    <Attachment orientation="vertical" className="media-attachment album-editor-card w-full has-data-[slot=attachment-content]:w-full">
     <AttachmentMedia variant="image"><img data-no-skeleton="" src={item.thumbnail||item.url} alt="" loading="lazy" decoding="async" draggable={false}/><span className="album-item-position">{index+1}{index===0?' · Kapak':''}</span></AttachmentMedia>
     <AttachmentContent><AttachmentTitle title={item.title||item.name}>{item.title||item.name}</AttachmentTitle></AttachmentContent>
     <AttachmentActions>
      <AttachmentAction className="size-8 bg-white text-neutral-900 shadow-sm max-sm:size-11" type="button" variant="outline" onClick={()=>void remove(index)} aria-label={`${index+1}. görseli albümden çıkar`} title="Albümden çıkar"><IconXmarkOutline12 strokeWidth={NUCLEO_STROKE_WIDTH} aria-hidden="true"/></AttachmentAction>
     </AttachmentActions>
    </Attachment>
   </li>)}</ol>
   {!items.length&&<p className="muted">Boş albümü kaydedebilirsin. Habere eklemek için en az bir fotoğraf ekle.</p>}
   </fieldset>
  </form>
  {usage.length>0&&<section className="album-usage" aria-labelledby="album-usage-title"><div className="album-usage-heading"><h2 id="album-usage-title" className="admin-section-title">Kullanıldığı içerikler <span className="muted">({usage.length})</span></h2><p className="small muted">İçeriklerde veya sürüm geçmişinde kullanılan albümler silinemez.</p></div><ul className="album-usage-list">{usage.map((u,index)=><li key={u.kind+u.id}>{index>0&&<Separator className="h-px w-full bg-neutral-200"/>}<a className="album-usage-row" href={(u.kind==='post'?'/admin/duzenle/':'/admin/sayfalar/')+u.id} target="_blank" rel="noopener"><img data-no-skeleton="" data-optimized-image="1" src={u.thumbnail||'/tema/images/fallback-160.webp'} alt="" width="64" height="40" loading="lazy" decoding="async"/><span className="min-w-0"><span className="album-usage-title" title={u.title}>{u.title}</span><span className="small muted">{({published:'Yayında',draft:'Taslak',archived:'Arşiv',trash:'Çöp',deleted:'Silinmiş'}[u.status]||u.status)} · {u.current?'İçerikte':'Yalnız geçmişte'}{u.history?` · ${u.history} geçmiş sürüm`:''}</span></span></a></li>)}</ul></section>}
  <Dialog open={confirm} onOpenChange={setConfirm}><DialogContent><DialogHeader><DialogTitle>Albüm silinsin mi?</DialogTitle><DialogDescription>Albüm silinecek. Fotoğraflar medya kütüphanesinde kalacak.</DialogDescription></DialogHeader><DialogFooter><Button variant="outline" onClick={()=>setConfirm(false)}>Vazgeç</Button><Button variant="destructive" onClick={()=>void save(true)}>Albümü sil</Button></DialogFooter></DialogContent></Dialog>
 </div>;
}
