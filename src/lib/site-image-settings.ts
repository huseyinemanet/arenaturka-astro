import {readAdminResult} from './admin-actions';
import {uploadMediaBatch,type MediaItem} from './media-picker-model';

export function initSiteImages(){
 const form=document.querySelector<HTMLFormElement>('#site-settings-form');
 const dialog=document.querySelector<HTMLDialogElement>('#site-image-picker');
 if(!form||!dialog)return;
 const controls=[...form.querySelectorAll<HTMLElement>('[data-site-image]')];
 const picker=dialog;
 const search=picker.querySelector<HTMLInputElement>('#site-image-search')!;
 const grid=picker.querySelector<HTMLElement>('[data-site-picker-grid]')!;
 const message=picker.querySelector<HTMLElement>('[data-site-picker-status]')!;
 const previous=picker.querySelector<HTMLButtonElement>('[data-site-picker-prev]')!;
 const next=picker.querySelector<HTMLButtonElement>('[data-site-picker-next]')!;
 const position=picker.querySelector<HTMLElement>('[data-site-picker-page]')!;
 const reset=picker.querySelector<HTMLButtonElement>('[data-site-picker-default]')!;
 const retry=picker.querySelector<HTMLButtonElement>('[data-site-picker-retry]')!;
 let target:HTMLElement|null=null,page=1,pages=1,request:AbortController|undefined;
 const field=(control:HTMLElement)=>control.querySelector<HTMLInputElement>('input[data-saved]')!;
 const preview=(control:HTMLElement)=>{
  const value=field(control).value;
  control.querySelector<HTMLImageElement>('img')!.src=value||control.dataset.default!;
 };
 const choose=(control:HTMLElement,url:string)=>{
  field(control).value=url;
  field(control).dispatchEvent(new Event('change',{bubbles:true}));
  preview(control);
 };
 async function load(){
  request?.abort();const current=new AbortController();request=current;
  previous.disabled=true;next.disabled=true;grid.replaceChildren();grid.setAttribute('aria-busy','true');
  message.textContent='Görseller yükleniyor…';retry.hidden=true;
  try{
   const response=await fetch('/api/media?'+new URLSearchParams({q:search.value,page:String(page)}),{signal:current.signal});
   if(!response.ok)throw new Error('Görseller alınamadı. Yeniden deneyin.');
   const data=await response.json() as {items:MediaItem[];pages:number;total:number};
   if(current.signal.aborted)return;
   pages=data.pages;position.textContent=page+' / '+pages;
   message.textContent=data.total?data.total.toLocaleString('tr-TR')+' görsel':'Görsel bulunamadı.';
   for(const item of data.items){
    const button=document.createElement('button');
    button.type='button';button.className='media-picker-card';
    const image=document.createElement('img');image.src=item.thumbnail||item.url;image.alt='';image.loading='lazy';
    const title=document.createElement('span');title.textContent=item.title||item.name;
    button.setAttribute('aria-label',(item.title||item.name)+' görselini seç');
    button.append(image,title);
    button.addEventListener('click',()=>{if(target)choose(target,item.url);picker.close();});
    grid.append(button);
   }
   previous.disabled=page<=1;next.disabled=page>=pages;
  }catch(error){
   if(!current.signal.aborted){message.textContent=error instanceof Error?error.message:'Görseller alınamadı.';retry.hidden=false;}
  }finally{if(!current.signal.aborted)grid.setAttribute('aria-busy','false');}
 }
 let uploading=false;
 form.addEventListener('submit',event=>{if(uploading)event.preventDefault();},true);
 for(const control of controls){
  const input=control.querySelector<HTMLInputElement>('[data-image-file]')!;
  const status=control.querySelector<HTMLElement>('[data-image-status]')!;
  const upload=async(file:File)=>{
   if(uploading)return;
   uploading=true;control.setAttribute('aria-busy','true');status.textContent='Görsel yükleniyor…';
   const buttons=[...form.querySelectorAll<HTMLButtonElement>('[data-image-library],button[type=submit],button[type=reset]')];
   const previousStates=buttons.map(button=>button.disabled);
   buttons.forEach(button=>button.disabled=true);
   const result=await uploadMediaBatch([file],async file=>{
    const data=new FormData();data.set('csrf',String(new FormData(form).get('csrf')||''));data.set('action','upload-media');data.set('file',file);data.set('alt','');
    const response=await fetch('/api/manage',{method:'POST',headers:{Accept:'application/json'},body:data,signal:AbortSignal.timeout(75000)});
    const result=await readAdminResult(response);
    if(!result.ok||!result.item)throw new Error(result.message||'Görsel yüklenemedi.');
    return result.item as MediaItem;
   },()=>{},Number(form.dataset.uploadMaxMb)||15);
   buttons.forEach((button,index)=>button.disabled=previousStates[index]);
   uploading=false;control.removeAttribute('aria-busy');
   if(result.items[0]){
    choose(control,result.items[0].url);status.textContent='Görsel hazır. Değişikliği kaydet.';
   }else status.textContent=result.failures[0]?.error||'Görsel yüklenemedi.';
   input.value='';
  };
  input.addEventListener('change',()=>{if(input.files?.[0])void upload(input.files[0]);});
  const open=()=>{
   if(uploading)return;
   target=control;page=1;search.value='';reset.disabled=!field(control).value;picker.showModal();void load();
  };
  control.querySelector('[data-image-library]')!.addEventListener('click',open);
  const drop=control.querySelector<HTMLElement>('[data-image-drop]');
  drop?.addEventListener('click',open);
  drop?.addEventListener('keydown',event=>{
   if(event.key==='Enter'||event.key===' '){event.preventDefault();open();}
  });
  drop?.addEventListener('dragover',event=>{event.preventDefault();drop.dataset.dragging='true';});
  drop?.addEventListener('dragleave',()=>delete drop.dataset.dragging);
  drop?.addEventListener('drop',event=>{
   event.preventDefault();delete drop.dataset.dragging;
   const file=event.dataTransfer?.files[0];if(file)void upload(file);
  });
 }
 form.addEventListener('reset',()=>queueMicrotask(()=>controls.forEach(control=>{
  preview(control);control.querySelector<HTMLElement>('[data-image-status]')!.textContent='';
 })));
 picker.querySelector('[data-site-picker-upload]')!.addEventListener('click',()=>{
  const input=target?.querySelector<HTMLInputElement>('[data-image-file]');
  picker.close();input?.click();
 });
 reset.addEventListener('click',()=>{if(target)choose(target,'');picker.close();});
 picker.querySelector('[data-site-picker-close]')!.addEventListener('click',()=>picker.close());
 picker.addEventListener('close',()=>{request?.abort();target=null;});
 picker.querySelector('[data-site-picker-search]')!.addEventListener('submit',event=>{event.preventDefault();page=1;void load();});
 previous.addEventListener('click',()=>{if(page>1){page--;void load();}});
 next.addEventListener('click',()=>{if(page<pages){page++;void load();}});
 picker.querySelector('[data-site-picker-retry]')!.addEventListener('click',()=>void load());
 window.addEventListener('pagehide',()=>request?.abort());
}
