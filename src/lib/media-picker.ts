import type {AlbumSummary} from './album-types';
import {mediaGalleryHtml} from './editor-media.mjs';
import {readAdminResult} from './admin-actions';
import {notifyAdmin} from './admin-toast';
import {setAdminFeedback} from './admin-feedback';
import {MediaSelection,uploadMediaBatch,mediaImagesHtml,type MediaItem} from './media-picker-model';
export function initMediaPicker({visual,source,getMode=()=> 'visual',onInsert=()=>{}}:{visual?:HTMLElement;source?:HTMLTextAreaElement;getMode?:()=>string;onInsert?:()=>void}={}){
 const dialog=document.querySelector<HTMLDialogElement>('#media-picker');if(!dialog)return;
 const query=dialog.querySelector<HTMLInputElement>('#media-picker-query')!,grid=dialog.querySelector<HTMLElement>('#media-picker-grid')!,status=dialog.querySelector<HTMLElement>('#media-picker-status')!;
 const use=dialog.querySelector<HTMLButtonElement>('#media-picker-use')!,prev=dialog.querySelector<HTMLButtonElement>('#media-picker-prev')!,next=dialog.querySelector<HTMLButtonElement>('#media-picker-next')!,alt=dialog.querySelector<HTMLInputElement>('#media-picker-alt')!;
 const cover=document.querySelector<HTMLInputElement>('#cover-field')!,preview=document.querySelector<HTMLImageElement>('#cover-preview')!,remove=document.querySelector<HTMLButtonElement>('#cover-remove')!;
 const uploadForm=dialog.querySelector<HTMLFormElement>('#media-picker-upload')!,uploadFields=dialog.querySelector<HTMLFieldSetElement>('#media-picker-upload-fields')!,uploadStatus=dialog.querySelector<HTMLElement>('#media-picker-upload-status')!,uploadButton=dialog.querySelector<HTMLButtonElement>('#media-picker-upload-submit')!,closeButton=dialog.querySelector<HTMLButtonElement>('#media-picker-close')!;
 const fileInput=uploadForm.querySelector<HTMLInputElement>('[type=file]')!,clear=dialog.querySelector<HTMLButtonElement>('#media-picker-clear')!;
 const selection=new MediaSelection();
 let assetSelect:((item:MediaItem)=>void)|undefined,assetReset:(()=>void)|undefined,canResetAsset=false;
 let editingGallery:HTMLElement|null=null,editingAlbum:HTMLElement|null=null;
 let pickerTab='media',selectedAlbum:AlbumSummary|null=null;
 const tabs=dialog.querySelector<HTMLElement>('#media-picker-tabs')!,albumPreview=dialog.querySelector<HTMLElement>('#media-picker-album-preview')!;
 albumPreview.inert=true;
 function syncTabs(){tabs.hidden=target==='asset'||target==='cover'||target==='album-images'||target==='gallery';tabs.querySelectorAll<HTMLButtonElement>('[data-picker-tab]').forEach(b=>{b.classList.toggle('selected',b.dataset.pickerTab===pickerTab);b.setAttribute('aria-pressed',String(b.dataset.pickerTab===pickerTab));b.disabled=uploading;});(dialog!.querySelector('#media-picker-upload-panel') as HTMLElement).hidden=pickerTab==='albums';albumPreview.hidden=pickerTab!=='albums'||!selectedAlbum;query.placeholder=pickerTab==='albums'?'Albümlerde ara…':'Görsellerde ara…';}
 tabs.querySelectorAll<HTMLButtonElement>('[data-picker-tab]').forEach(b=>b.addEventListener('click',()=>{pickerTab=b.dataset.pickerTab!;query.value='';page=1;selectedAlbum=null;syncTabs();void load();}));
 let uploading=false,target='cover',page=1,pages=1,range:Range|null=null,sourceStart=0,sourceEnd=0,controller:AbortController|null=null,timer:ReturnType<typeof setTimeout>,retryFiles:File[]|null=null;
 document.addEventListener('selectionchange',()=>{const selected=window.getSelection();if(selected?.rangeCount&&visual?.contains(selected.anchorNode)&&visual.contains(selected.focusNode))range=selected.getRangeAt(0).cloneRange();});
 function setCover(url:string,thumbnail=url){cover.value=url;cover.dispatchEvent(new Event('change',{bubbles:true}));preview.hidden=!url;remove.disabled=!url;if(url)preview.src=thumbnail;else preview.removeAttribute('src');}
 remove?.addEventListener('click',()=>{setCover('');notifyAdmin('Kapak kaldırıldı. Değişikliği kaydetmeyi unutma.');});
 function syncSelection(){
  syncTabs();
  if(pickerTab==='albums'){use.disabled=!selectedAlbum||!selectedAlbum.count;use.textContent='Albümü ekle';clear.hidden=true;dialog!.querySelector('#media-picker-selected')!.textContent=selectedAlbum?selectedAlbum.name+' · '+selectedAlbum.count+' fotoğraf':'';(dialog!.querySelector('#media-picker-alt-label') as HTMLElement).hidden=true;return;}
  (dialog!.querySelector('#media-picker-alt-label') as HTMLElement).hidden=target!=='content';
  const ids=[...selection.items.keys()];
  grid.querySelectorAll<HTMLButtonElement>('.media-picker-card').forEach(button=>{const index=ids.indexOf(Number(button.dataset.mediaId));button.setAttribute('aria-pressed',String(index>=0));if(index>=0)button.dataset.selectionOrder=String(index+1);else delete button.dataset.selectionOrder;});
  use.disabled=uploading||(!ids.length&&target!=='album-images');use.textContent=target==='asset'?'Görseli kullan':target==='cover'?'Kapak olarak kullan':target==='album-images'?'Seçimi uygula':ids.length?`${ids.length} görseli içeriğe ekle`:'İçeriğe ekle';
  dialog.querySelector('#media-picker-selected')!.textContent=target!=='cover'&&target!=='asset'?`${ids.length} görsel seçildi · Seçim sırasıyla eklenir.`:'';
  clear.disabled=uploading||(target==='asset'?!canResetAsset:!ids.length);clear.hidden=target!=='asset'&&target!=='content'&&target!=='album-images';clear.textContent=target==='asset'?'Varsayılana dön':'Seçimi temizle';
  alt.disabled=uploading||!selection.current;alt.value=selection.current?.alt||'';
 }
 alt.addEventListener('input',()=>{if(selection.current)selection.current.alt=alt.value;});
 clear.addEventListener('click',()=>{if(target==='asset'){assetReset?.();dialog.close();return;}selection.clear();syncSelection();});
 async function load(preferred:MediaItem[]=[]){
  controller?.abort();controller=new AbortController();const current=controller;
  prev.disabled=true;next.disabled=true;grid.setAttribute('aria-busy','true');grid.replaceChildren();setAdminFeedback(status,'Görseller yükleniyor…','loading');grid.append(dialog.querySelector<HTMLTemplateElement>('#media-picker-loading-template')!.content.cloneNode(true));
  try{
   const response=await fetch((pickerTab==='albums'?'/api/albums':'/api/media')+'?'+new URLSearchParams({q:query.value,page:String(page)}),{signal:current.signal});
   if(!response.ok||!response.headers.get('content-type')?.includes('application/json'))throw new Error('load');
   const data=await response.json();if(current.signal.aborted)return;
   pages=data.pages;grid.replaceChildren();setAdminFeedback(status,data.total?`${data.total.toLocaleString('tr-TR')} ${pickerTab==='albums'?'albüm':'görsel'}`:'');
   dialog.querySelector('#media-picker-page')!.textContent=`${page} / ${pages}`;
   if(pickerTab==='albums'){
    for(const item of data.items as AlbumSummary[]){const button=document.createElement('button');button.type='button';button.className='media-picker-card';button.setAttribute('aria-pressed',String(selectedAlbum?.id===item.id));button.disabled=!item.count;const image=document.createElement('img');image.src=item.cover||'';image.alt='';image.loading='lazy';const label=document.createElement('span');label.textContent=item.name+' · '+item.count+' fotoğraf';if(item.cover)button.append(image);button.append(label);button.onclick=()=>{selectedAlbum=item;grid.querySelectorAll('button').forEach(b=>b.setAttribute('aria-pressed',String(b===button)));albumPreview.innerHTML=item.preview;albumPreview.hidden=false;syncSelection();};grid.append(button);}
    if(!data.items.length){const message=document.createElement('p');message.textContent='Albüm bulunamadı. Medya kütüphanesindeki Albümler sekmesinden oluşturabilirsin.';grid.append(message);}
    prev.disabled=page<=1;next.disabled=page>=pages;return;
   }
   const pinned=new Map(preferred.map(item=>[item.id,item]));
   const items:MediaItem[]=[...pinned.values(),...data.items.filter((item:MediaItem)=>!pinned.has(item.id))];
   if(!items.length)grid.append(dialog.querySelector<HTMLTemplateElement>('#media-picker-empty-template')!.content.cloneNode(true));
   for(const item of items){
    const button=document.createElement('button');button.type='button';button.className='media-picker-card';button.dataset.mediaId=String(item.id);button.setAttribute('aria-label',item.alt+' '+item.name);
    const image=document.createElement('img');image.src=item.thumbnail;image.alt='';image.loading='lazy';image.decoding='async';
    const preview=document.createElement('span');preview.className='admin-media-preview';preview.append(image);
    const caption=document.createElement('span');caption.className='admin-media-caption';caption.textContent=item.title||item.name;button.title=item.alt||item.title||item.name;button.append(preview,caption);
    button.addEventListener('click',()=>{if(!uploading){selection.toggle(item);syncSelection();}});grid.append(button);
   }
   grid.scrollTop=0;prev.disabled=page<=1;next.disabled=page>=pages;
  }catch(error){if(!current.signal.aborted){grid.replaceChildren();setAdminFeedback(status,'Görseller yüklenemedi. Ara düğmesiyle tekrar deneyebilirsin.','error');notifyAdmin('Görseller yüklenemedi. Tekrar deneyebilirsin.','error');dialog.querySelector('#media-picker-page')!.textContent='';}}
  finally{if(controller===current){grid.removeAttribute('aria-busy');syncSelection();}}
 }
 function uploadBusy(busy:boolean){
  uploading=busy;closeButton.disabled=busy;uploadFields.disabled=busy;query.disabled=busy;(dialog.querySelector('#media-picker-search button') as HTMLButtonElement).disabled=busy;
  prev.disabled=busy||page<=1;next.disabled=busy||page>=pages;
  grid.setAttribute('aria-busy',String(busy));uploadForm.setAttribute('aria-busy',String(busy));syncSelection();
 }
 fileInput.addEventListener('change',()=>{retryFiles=null;uploadButton.textContent='Yükle';setAdminFeedback(uploadStatus,'');});
 uploadForm.addEventListener('submit',async event=>{
  event.preventDefault();if(uploading)return;
  const files=retryFiles??[...(fileInput.files||[])];if(!files.length){notifyAdmin('Yüklenecek görselleri seç.','error');return;}
  const template=new FormData(uploadForm);clearTimeout(timer);controller?.abort();uploadBusy(true);uploadButton.textContent='Yükleniyor…';setAdminFeedback(uploadStatus,'Görseller yükleniyor…','loading');
  const result=await uploadMediaBatch(files,async file=>{
   const data=new FormData();data.set('csrf',String(template.get('csrf')||''));data.set('action','upload-media');data.set('alt',String(template.get('alt')||''));data.set('file',file);
   const response=await fetch('/api/manage',{method:'POST',body:data,headers:{Accept:'application/json'},signal:AbortSignal.timeout(75000)});
   const json=await readAdminResult(response);
   if(!json.ok||!json.item)throw new Error(json.message||'Görsel yüklenemedi. Lütfen tekrar dene.');
   return json.item as MediaItem;
  },(done,total)=>{setAdminFeedback(uploadStatus,`${done} / ${total} dosya işlendi`,'loading');},Number(uploadForm.dataset.maxMb)||15);
  // Keep successful items selected even if a later file fails.
  for(const item of (target==='cover'||target==='asset')?result.items.slice(0,1):result.items)selection.add(item);
  retryFiles=result.failures.length?result.failures.map(failure=>failure.file):null;
  uploadBusy(false);uploadButton.textContent=retryFiles?`Başarısızları yeniden dene (${retryFiles.length})`:'Yükle';
  setAdminFeedback(uploadStatus,'');
  notifyAdmin(`${result.items.length} dosya yüklendi.${result.failures.length?' '+result.failures.length+' dosya yüklenemedi: '+result.failures.map(f=>f.file.name+': '+f.error).join('; ').slice(0,400):''}`,result.failures.length?'error':'success');
  if(!retryFiles){uploadForm.reset();(dialog.querySelector('#media-picker-upload-panel') as HTMLDetailsElement).open=false;}
  if(result.items.length){query.value='';page=1;await load(result.items);if(selection.items.size)use.focus();}
 });
 function openPicker(nextTarget:string){
  editingGallery=null;editingAlbum=null;pickerTab='media';selectedAlbum=null;target=nextTarget;selection.multiple=target!=='cover'&&target!=='asset';selection.clear();sourceStart=source?.selectionStart||0;sourceEnd=source?.selectionEnd||0;
  dialog.querySelector('#media-picker-purpose')!.textContent=target==='asset'?'Site görseli için tek görsel seç':target==='cover'?'Kapak için tek görsel seç':'Tek görsel seç veya galeri oluşturmak için birden fazla görsel seç';
  (dialog.querySelector('#media-picker-alt-label') as HTMLElement).hidden=target!=='content';syncSelection();dialog.showModal();void load();query.focus();
 }
 document.querySelectorAll<HTMLButtonElement>('[data-media-target]').forEach(button=>button.addEventListener('click',()=>openPicker(button.dataset.mediaTarget!)));
 document.addEventListener('arena-pick-album-images',event=>{openPicker('album-images');for(const item of (event as CustomEvent<MediaItem[]>).detail)selection.add(item);syncSelection();});
 document.addEventListener('arena-replace-album',event=>{openPicker('content');editingAlbum=(event as CustomEvent<HTMLElement>).detail;pickerTab='albums';syncTabs();void load();});
 document.addEventListener('arena-new-gallery',()=>openPicker('gallery'));
 document.addEventListener('arena-edit-gallery',event=>{
  pickerTab='media';editingGallery=(event as CustomEvent<HTMLElement>).detail;target='gallery';selection.multiple=true;selection.clear();
  editingGallery.querySelectorAll<HTMLImageElement>('img').forEach((img,index)=>selection.add({id:-(index+1),url:img.getAttribute('src')||'',thumbnail:img.src,name:'Galerideki görsel '+(index+1),alt:img.alt,caption:img.closest('figure')?.querySelector('figcaption')?.textContent||''}));
  dialog.querySelector('#media-picker-purpose')!.textContent='Galeriye eklenecek görselleri seç';syncSelection();dialog.showModal();void load();
 });
 closeButton.addEventListener('click',()=>{if(!uploading)dialog.close();});
 dialog.addEventListener('cancel',event=>{if(uploading)event.preventDefault();});
 dialog.addEventListener('close',()=>{controller?.abort();clearTimeout(timer);});
 dialog.querySelector('#media-picker-search')!.addEventListener('submit',event=>{event.preventDefault();clearTimeout(timer);page=1;void load();});
 query.addEventListener('input',()=>{clearTimeout(timer);controller?.abort();timer=setTimeout(()=>{page=1;void load();},250);});
 prev.addEventListener('click',()=>{if(page>1){page--;void load();}});next.addEventListener('click',()=>{if(page<pages){page++;void load();}});
 // Native insertHTML otherwise moves an album heading into the surrounding paragraph.
 function editorBlockHtml(html:string){const template=document.createElement('template');template.innerHTML=html;template.content.querySelectorAll<HTMLElement>('.arena-album').forEach(node=>node.contentEditable='false');return template.innerHTML;}
 function insertHtml(html:string){
  if(!visual||!source)return;
  if(getMode()==='source'){
   source.setRangeText(html,sourceStart,sourceEnd,'end');source.focus();source.dispatchEvent(new Event('input',{bubbles:true}));
  }else{
   visual.focus();const insertion=range&&visual.contains(range.commonAncestorContainer)?range.cloneRange():document.createRange();
   if(!range||!visual.contains(insertion.commonAncestorContainer)){insertion.selectNodeContents(visual);insertion.collapse(false);}
   const selected=window.getSelection();selected?.removeAllRanges();selected?.addRange(insertion);
   const atomic=html.includes('arena-album');const markup=atomic?editorBlockHtml(html)+'<p><br></p>':html;
   // Some engines report false after inserting. Avoid adding the same block twice.
   const before=visual.innerHTML;
   if(!document.execCommand('insertHTML',false,markup)&&visual.innerHTML===before){insertion.deleteContents();const template=document.createElement('template');template.innerHTML=markup;insertion.insertNode(template.content);}
   visual.dispatchEvent(new Event('input',{bubbles:true}));onInsert();
  }
 }
 use.addEventListener('click',()=>{
  if(uploading)return;
  if(target==='album-images'){dialog.close();document.dispatchEvent(new CustomEvent('arena-album-media-selected',{detail:selection.values}));return;}
  if(pickerTab==='albums'){
   if(!selectedAlbum?.count)return;const html=selectedAlbum.preview;dialog.close();
   if(editingAlbum&&visual?.contains(editingAlbum)){const selected=window.getSelection(),r=document.createRange();r.selectNode(editingAlbum);visual.focus();selected?.removeAllRanges();selected?.addRange(r);document.execCommand('insertHTML',false,editorBlockHtml(html));editingAlbum=null;onInsert();return;}
   insertHtml(html);return;
  }
  if(!selection.items.size)return;
  if(target==='asset'){assetSelect?.(selection.values[0]);dialog.close();return;}
  if(target==='cover'){setCover(selection.values[0].url,selection.values[0].thumbnail);dialog.close();notifyAdmin('Kapak seçildi. Değişikliği kaydetmeyi unutma.');return;}
  const count=selection.items.size;const html=target==='gallery'||count>1?mediaGalleryHtml(selection.values):mediaImagesHtml(selection.values);dialog.close();
  if(editingGallery&&visual?.contains(editingGallery)){editingGallery.outerHTML=html;editingGallery=null;onInsert();return;}
  insertHtml(html);
   notifyAdmin(`${count} görsel içeriğe eklendi. Haberi kaydetmeyi unutma.`);
 });
 return {
  openAsset({onSelect,onReset,canReset=false,file}:{onSelect:(item:MediaItem)=>void;onReset:()=>void;canReset?:boolean;file?:File}){
   if(uploading)return;
   assetSelect=onSelect;assetReset=onReset;canResetAsset=canReset;
   openPicker('asset');
   if(file){
    const transfer=new DataTransfer();transfer.items.add(file);fileInput.files=transfer.files;
    retryFiles=null;uploadButton.textContent='Yükle';
    (dialog.querySelector('#media-picker-upload-panel') as HTMLDetailsElement).open=true;
    uploadForm.requestSubmit();
   }
  }
 };

}
