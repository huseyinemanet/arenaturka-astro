import {useEffect,useRef,useState} from 'react';
import {Button} from './ui/button';
import {Input} from './ui/input';
import {Label} from './ui/label';
import {Dialog,DialogContent,DialogHeader,DialogTitle,DialogDescription,DialogFooter} from './ui/dialog';
import type {Album} from '../lib/album-types';
import type {MediaItem} from '../lib/render-models';
import {readAdminResult,navigateAdminResult,adminFailure} from '../lib/admin-actions';
import {initUnsavedNavigation} from '../lib/unsaved-navigation';
export default function AlbumEditor({album,csrf}:{album:Album|null;csrf:string}){
 const [name,setName]=useState(album?.name||''),[items,setItems]=useState<MediaItem[]>(album?.items||[]),[busy,setBusy]=useState(false),[error,setError]=useState(''),[conflict,setConflict]=useState(false),[confirm,setConfirm]=useState(false),[ready,setReady]=useState(false);
 const drag=useRef<number|null>(null),dirty=useRef(false),leaving=useRef(false),saving=useRef(false);
 dirty.current=name!==(album?.name||'')||JSON.stringify(items.map(i=>i.id))!==JSON.stringify((album?.items||[]).map(i=>i.id));
 useEffect(()=>{setReady(true);const receive=(e:Event)=>setItems((e as CustomEvent<MediaItem[]>).detail);document.addEventListener('arena-album-media-selected',receive);return ()=>document.removeEventListener('arena-album-media-selected',receive);},[]);
 useEffect(()=>{initUnsavedNavigation({isDirty:()=>dirty.current||saving.current,isLeaving:()=>leaving.current,allowLeave:()=>{leaving.current=true;}});const restore=(event:PageTransitionEvent)=>{if(event.persisted){leaving.current=false;saving.current=false;setBusy(false);}};window.addEventListener('pageshow',restore);return ()=>window.removeEventListener('pageshow',restore);},[]);
 const move=(from:number,to:number)=>{if(to<0||to>=items.length)return;setItems(current=>{const next=[...current];const [item]=next.splice(from,1);next.splice(to,0,item);return next;});};
 const save=async(remove=false)=>{
  if(saving.current)return;saving.current=true;setBusy(true);setError('');setConfirm(false);
  try{
   const data=new FormData();Object.entries({csrf,action:remove?'delete-album':'save-album',id:album?.id||'',version:String(album?.version||0),name,media_ids:JSON.stringify(items.map(i=>i.id)),confirm:'yes'}).forEach(([key,value])=>data.set(key,value));
   const response=await fetch('/api/manage',{method:'POST',body:data,headers:{Accept:'application/json'},signal:AbortSignal.timeout(30000)});const result=await readAdminResult(response);
   if(!result.ok){setConflict(!!result.conflict);throw new Error(result.message);}
   if(!result.location?.startsWith('/admin/medya/albumler'))throw new Error('Kayıt doğrulanamadı.');leaving.current=true;navigateAdminResult(result);
  }catch(cause){setError(adminFailure(cause));saving.current=false;setBusy(false);}
 };
 const usage=album?.usage||[],published=usage.filter(u=>u.current&&u.status==='published').length;
 return <>
  <div className="page-heading"><h1>{album?'Albümü düzenle':'Albüm oluştur'}<span className="accent">.</span></h1><a className="button secondary" href="/admin/medya/albumler">Vazgeç</a></div>
  {error&&<div role="alert" className="panel p-4 mb-4">{error}</div>}
  {conflict&&<p className="mb-4">Yazdıkların korunuyor. <a className="text-link" href={location.pathname} target="_blank" rel="noopener">Güncel albümü yeni sekmede aç</a></p>}
  <form data-field-feedback-ready="true" className="panel p-5 grid gap-5" onSubmit={event=>{event.preventDefault();void save();}} aria-busy={busy}>
   <fieldset disabled={busy||!ready} className="grid gap-5 border-0 p-0 m-0 min-w-0"><div className="grid gap-2"><Label className="justify-start text-left" htmlFor="album-name">Albüm adı</Label><Input id="album-name" name="name" value={name} required maxLength={150} onChange={e=>setName(e.target.value)}/></div>
   <div className="flex flex-wrap items-center gap-3"><Button type="button" variant="outline" onClick={()=>document.dispatchEvent(new CustomEvent('arena-pick-album-images',{detail:items}))}>Görsel ekle / Yeni görsel yükle</Button><span className="small muted">{items.length} / 200 fotoğraf · İlk fotoğraf albüm kapağıdır.</span></div>
   {items.length>200&&<p role="alert">En fazla 200 fotoğraf seçebilirsin.</p>}
   <ol className="album-editor-items">{items.map((item,index)=><li key={item.id} className="album-editor-row" draggable onDragStart={()=>{drag.current=index;}} onDragOver={e=>e.preventDefault()} onDrop={e=>{e.preventDefault();if(drag.current!==null)move(drag.current,index);drag.current=null;}} onDragEnd={()=>{drag.current=null;}}><img data-no-skeleton="" src={item.thumbnail} alt="" loading="lazy" width="96" height="60"/><div className="min-w-0"><strong>{index+1}. {item.title||item.name}</strong><p className="small muted">{item.alt||'Alternatif metin eklenmemiş'}</p></div><div className="flex flex-wrap gap-2"><Button type="button" size="sm" variant="outline" disabled={index===0} onClick={()=>move(index,index-1)} aria-label={`${index+1}. görseli yukarı taşı`}>Yukarı</Button><Button type="button" size="sm" variant="outline" disabled={index===items.length-1} onClick={()=>move(index,index+1)} aria-label={`${index+1}. görseli aşağı taşı`}>Aşağı</Button><Button type="button" size="sm" variant="ghost" onClick={()=>setItems(current=>current.filter(i=>i.id!==item.id))}>Albümden çıkar</Button></div></li>)}</ol>
   {!items.length&&<p className="muted">Boş albümü kaydedebilirsin. Habere eklemek için en az bir fotoğraf ekle.</p>}
   {published>0&&<p className="album-impact">Bu albüm {published} yayınlanmış içerikte kullanılıyor. Kaydettiğinde bu içeriklerdeki albüm de güncellenecek.</p>}
   <div className="flex flex-wrap gap-3"><Button type="submit" disabled={!name.trim()||items.length>200}>{busy?'Kaydediliyor…':'Kaydet'}</Button>{album&&<Button type="button" variant="destructive" disabled={usage.length>0} onClick={()=>setConfirm(true)}>Albümü sil</Button>}</div>
   </fieldset>
  </form>
  {usage.length>0&&<section className="panel p-5 mt-5"><h2 className="admin-section-title">Kullanıldığı içerikler</h2><p className="small muted mb-4">İçeriklerde veya sürüm geçmişinde kullanılan albümler silinemez.</p><ul className="grid gap-3">{usage.map(u=><li key={u.kind+u.id}><a className="text-link" href={(u.kind==='post'?'/admin/duzenle/':'/admin/sayfalar/')+u.id} target="_blank" rel="noopener">{u.title}</a> <span className="small muted">· {({published:'Yayında',draft:'Taslak',archived:'Arşiv',trash:'Çöp',deleted:'Silinmiş'}[u.status]||u.status)} · {u.current?'İçerikte':'Yalnız geçmişte'}{u.history?` · ${u.history} geçmiş sürüm`:''}</span></li>)}</ul></section>}
  <Dialog open={confirm} onOpenChange={setConfirm}><DialogContent><DialogHeader><DialogTitle>Albüm silinsin mi?</DialogTitle><DialogDescription>Albüm silinecek. Fotoğraflar medya kütüphanesinde kalacak.</DialogDescription></DialogHeader><DialogFooter><Button variant="outline" onClick={()=>setConfirm(false)}>Vazgeç</Button><Button variant="destructive" onClick={()=>void save(true)}>Albümü sil</Button></DialogFooter></DialogContent></Dialog>
 </>;
}
