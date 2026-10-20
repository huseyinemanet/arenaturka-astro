import {useState,useRef} from 'react';
import {createRoot} from 'react-dom/client';
import {Button} from '../components/ui/button';
import {Input} from '../components/ui/input';
import {Label} from '../components/ui/label';
import {Dialog,DialogContent,DialogHeader,DialogTitle,DialogDescription,DialogFooter} from '../components/ui/dialog';
import {mediaEmbedHtml,parseMediaUrl,mediaGalleryHtml} from './editor-media.mjs';
type GalleryItem={url:string;alt:string;caption:string};
type MediaToolsProps={selected:HTMLElement|null;insert:(html:string)=>void;changed:()=>void;clear:()=>void};
function MediaTools({selected,insert,changed,clear}:MediaToolsProps){
 const [mode,setMode]=useState<'embed'|'gallery'|null>(null),[url,setUrl]=useState(''),[error,setError]=useState(''),[items,setItems]=useState<GalleryItem[]>([]);
 const target=useRef<HTMLElement|null>(null),afterClose=useRef<(()=>void)|null>(null);
 const close=(action?:()=>void)=>{afterClose.current=action||null;setMode(null);};
 const openEmbed=(node:HTMLElement|null)=>{target.current=node;setUrl(node?.dataset.mediaUrl||'');setError('');setMode('embed');};
 const newGallery=()=>document.dispatchEvent(new Event('arena-new-gallery'));
 const edit=()=>{if(!selected)return;if(selected.classList.contains('arena-embed')){openEmbed(selected);return;}target.current=selected;setItems([...selected.querySelectorAll('img')].map(img=>({url:img.getAttribute('src')||'',alt:img.alt,caption:img.closest('figure')?.querySelector('figcaption')?.textContent||''})));setMode('gallery');};
 const applyEmbed=()=>{const html=mediaEmbedHtml(url);if(!html){setError('Geçerli bir HTTPS YouTube, Vimeo veya X paylaşım bağlantısı gir.');return;}const node=target.current;close(()=>{if(node){node.outerHTML=html;clear();changed();}else insert(html);});};
 const applyGallery=(addMore=false)=>{const node=target.current;if(!node)return;close(()=>{let replacement:HTMLElement|null=null;if(items.length){const template=document.createElement('template');template.innerHTML=mediaGalleryHtml(items);replacement=template.content.firstElementChild as HTMLElement;node.replaceWith(replacement);}else node.remove();clear();changed();if(addMore){if(replacement)document.dispatchEvent(new CustomEvent('arena-edit-gallery',{detail:replacement}));else newGallery();}});};
 const move=(index:number,offset:number)=>setItems(current=>{const next=[...current];[next[index],next[index+offset]]=[next[index+offset],next[index]];return next;});
 return <>
  <div className="editor-media-tools" role="group" aria-label="İçerik medyası">
   <Button type="button" variant="outline" size="sm" onClick={()=>openEmbed(null)}>Video / X ekle</Button>
   <Button type="button" variant="outline" size="sm" onClick={newGallery}>Galeri ekle</Button>
   <Button type="button" variant="ghost" size="sm" disabled={!selected} onClick={edit}>Medya bloğunu düzenle</Button>
  </div>
  <Dialog open={mode!==null} onOpenChange={open=>{if(!open)close();}} onOpenChangeComplete={open=>{if(!open){const action=afterClose.current;afterClose.current=null;action?.();}}}>
   <DialogContent className="gap-0 p-0 sm:max-w-2xl max-h-[85dvh] overflow-y-auto">
    <DialogHeader className="p-4 pr-12"><DialogTitle>{mode==='gallery'?'Galeriyi düzenle':'Video veya X paylaşımı'}</DialogTitle><DialogDescription>{mode==='gallery'?'Görselleri sırala, alternatif metin ve açıklamalarını düzenle.':'YouTube, Vimeo veya X paylaşım bağlantısını ekle.'}</DialogDescription></DialogHeader>
    {mode==='embed'?<div className="grid gap-2 px-4 pb-4"><Label htmlFor="editor-media-url">Bağlantı</Label><Input id="editor-media-url" type="url" value={url} onChange={event=>{setUrl(event.target.value);setError('');}} placeholder="https://…" aria-invalid={!!error} aria-describedby={error?'editor-media-error':undefined} onKeyDown={event=>{if(event.key==='Enter'){event.preventDefault();applyEmbed();}}}/>{error&&<p id="editor-media-error" role="alert" className="text-sm text-destructive">{error}</p>}</div>:<div className="grid gap-4 px-4 pb-4">{items.length===0&&<p className="text-sm text-muted-foreground">Galeride görsel kalmadı. Yeni görsel ekleyebilir veya bloğu kaldırmak için Uygula seçebilirsin.</p>}{items.map((item,index)=><div key={index} className="editor-gallery-row"><img src={item.url} alt=""/><div className="grid gap-2"><Label htmlFor={'gallery-alt-'+index}>{index+1}. görsel alternatif metni</Label><Input id={'gallery-alt-'+index} value={item.alt} onChange={event=>setItems(current=>current.map((entry,i)=>i===index?{...entry,alt:event.target.value}:entry))}/><Label htmlFor={'gallery-caption-'+index}>Görsel açıklaması</Label><Input id={'gallery-caption-'+index} value={item.caption} onChange={event=>setItems(current=>current.map((entry,i)=>i===index?{...entry,caption:event.target.value}:entry))}/><div className="flex flex-wrap gap-2"><Button type="button" variant="outline" size="sm" disabled={index===0} onClick={()=>move(index,-1)} aria-label={`${index+1}. görseli yukarı taşı`}>Yukarı</Button><Button type="button" variant="outline" size="sm" disabled={index===items.length-1} onClick={()=>move(index,1)} aria-label={`${index+1}. görseli aşağı taşı`}>Aşağı</Button><Button type="button" variant="ghost" size="sm" onClick={()=>setItems(current=>current.filter((_,i)=>i!==index))}>Çıkar</Button></div></div></div>)}</div>}
    <DialogFooter className="mx-0 mb-0 flex-wrap"><Button type="button" variant="outline" onClick={()=>close()}>Vazgeç</Button>{mode==='embed'&&target.current&&<><Button type="button" variant="ghost" onClick={()=>close(()=>{const node=target.current!;const link=document.createElement('a');link.href=node.dataset.mediaUrl!;link.textContent=link.href;node.replaceWith(link);clear();changed();})}>Bağlantıya çevir</Button><Button type="button" variant="destructive" onClick={()=>close(()=>{target.current?.remove();clear();changed();})}>Bloğu kaldır</Button></>}{mode==='gallery'&&<Button type="button" variant="outline" onClick={()=>applyGallery(true)}>Görsel ekle</Button>}<Button type="button" onClick={()=>mode==='gallery'?applyGallery():applyEmbed()}>{mode==='gallery'?'Uygula':'Ekle / Güncelle'}</Button></DialogFooter>
   </DialogContent>
  </Dialog>
 </>;
}
export function initEditorMedia({visual,source,getMode,onChange}:{visual:HTMLElement;source:HTMLTextAreaElement;getMode:()=>string;onChange:()=>void}){
 let selected:HTMLElement|null=null;
 const host=document.createElement('div');visual.parentElement!.insertBefore(host,visual);const root=createRoot(host);
 function render(){root.render(<MediaTools selected={selected} insert={insert} changed={onChange} clear={()=>select(null)}/>);}
 let range:Range|null=null;
 document.addEventListener('selectionchange',()=>{const s=getSelection();if(s?.rangeCount&&visual.contains(s.anchorNode)&&visual.contains(s.focusNode))range=s.getRangeAt(0).cloneRange();});
 function insert(html:string){
  if(getMode()==='source'){source.setRangeText(html,source.selectionStart,source.selectionEnd,'end');source.dispatchEvent(new Event('input',{bubbles:true}));}
  else{
   const insertion=range&&visual.contains(range.commonAncestorContainer)?range.cloneRange():document.createRange();
   if(!range||!visual.contains(insertion.commonAncestorContainer)){insertion.selectNodeContents(visual);insertion.collapse(false);}
   let top:Node|null=insertion.startContainer===visual?null:insertion.startContainer;
   while(top&&top.parentNode!==visual)top=top.parentNode;
   if(top){insertion.setStartAfter(top);insertion.collapse(true);if(top instanceof HTMLElement&&!top.textContent?.trim()&&!top.querySelector('img,figure,iframe'))top.remove();}
   const template=document.createElement('template');template.innerHTML=html+'<p><br></p>';const tail=template.content.lastChild!;insertion.insertNode(template.content);
   const caret=document.createRange();caret.selectNodeContents(tail);caret.collapse(true);visual.focus();const selection=getSelection();selection?.removeAllRanges();selection?.addRange(caret);range=caret.cloneRange();
  }
  onChange();
 }
 function select(node:HTMLElement|null){selected?.classList.remove('editor-media-selection');selected=node;selected?.classList.add('editor-media-selection');render();}
 window.addEventListener('blur',()=>{setTimeout(()=>{const active=document.activeElement;if(active instanceof HTMLIFrameElement&&visual.contains(active))select(active.closest<HTMLElement>('.arena-embed'));},0);});
 visual.addEventListener('click',event=>{const target=event.target as HTMLElement;const block=target.closest<HTMLElement>('.arena-gallery,.arena-embed');select(block&&visual.contains(block)?block:null);if(block?.classList.contains('arena-embed'))event.preventDefault();});

 visual.addEventListener('paste',event=>{
  const text=event.clipboardData?.getData('text/plain').trim();if(!text||!parseMediaUrl(text))return;
  const selection=getSelection();const anchor=selection?.anchorNode;const element=anchor?.nodeType===1?anchor as HTMLElement:anchor?.parentElement;
  const block=element?.closest('p,div,li,pre,figure');
  if(element?.closest('a,pre,code,.arena-embed,.arena-gallery')||!selection?.isCollapsed)return;
  if(block&&block!==visual&&(block.textContent||'').trim())return;
  event.preventDefault();insert(mediaEmbedHtml(text));
 });
 render();return {clearSelection:()=>select(null)};
}
