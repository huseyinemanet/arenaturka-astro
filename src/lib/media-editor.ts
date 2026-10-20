import {initUnsavedNavigation} from './unsaved-navigation';
import {notifyAdmin} from './admin-toast';
export function initMediaEditor(){
 const form=document.querySelector<HTMLFormElement>('#media-edit-form');if(!form)return;
 const fields=[...form.querySelectorAll<HTMLInputElement|HTMLTextAreaElement>('[name=title],[name=alt],[name=caption],[name=description]')];
 const initial=fields.map(field=>field.value),status=document.querySelector('#media-save-state')!,image=document.querySelector<HTMLImageElement>('#media-edit-image')!,caption=document.querySelector<HTMLElement>('#media-caption-preview')!;
 let saved=false;
 const dirty=()=>fields.some((field,i)=>field.value!==initial[i]);
 const sync=()=>{status.textContent=dirty()?'Kaydedilmemiş değişiklikler var.':'Değişiklik yok.';image.alt=(form.elements.namedItem('alt') as HTMLInputElement).value;caption.textContent=(form.elements.namedItem('caption') as HTMLTextAreaElement).value;caption.hidden=!caption.textContent.trim();};
 form.addEventListener('input',()=>{saved=false;sync();});
 form.addEventListener('reset',event=>{event.preventDefault();fields.forEach((field,index)=>field.value=initial[index]);saved=false;sync();});
 form.addEventListener('admin:result',event=>{const result=(event as CustomEvent).detail;saved=!!result.ok;if(result.conflict){const panel=document.querySelector<HTMLElement>('#media-conflict');if(panel)panel.hidden=false;}});
 initUnsavedNavigation({isDirty:dirty,isLeaving:()=>saved});
 document.addEventListener('keydown',event=>{if((event.ctrlKey||event.metaKey)&&event.key.toLowerCase()==='s'){event.preventDefault();if(!form.dataset.adminPending)form.requestSubmit();}});
 const dimensions=document.querySelector('#media-dimensions')!;
 const measure=()=>{dimensions.textContent=image.naturalWidth?image.naturalWidth+' × '+image.naturalHeight+' px':'Ölçüler okunamadı.';};
 image.addEventListener('load',measure);image.addEventListener('error',measure);if(image.complete)measure();
 document.querySelector('#media-copy-url')!.addEventListener('click',async()=>{try{await navigator.clipboard.writeText(new URL((document.querySelector('#media-file-url') as HTMLInputElement).value,location.origin).href);notifyAdmin('Medya bağlantısı panoya kopyalandı.');}catch{notifyAdmin('Bağlantı kopyalanamadı.','error');}});
}
