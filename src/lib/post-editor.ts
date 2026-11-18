import {initEditorTables} from './editor-tables';
import {initEditorTooltips} from './editor-tooltips';
import {initEditorAlbums,serializeEditorAlbums} from './editor-albums';
import {initEditorMedia} from './editor-media-controls';
import {initEditorPreviews,serializeEditorEmbeds} from './editor-media-preview';
import {initUnsavedNavigation} from './unsaved-navigation';
import {notifyAdmin} from './admin-toast';
import {readAdminResult, adminFailure, navigateAdminResult} from './admin-actions';
import pellIcons from './pell-icons.json';
import {init,exec} from 'pell';
import 'pell/dist/pell.css';
import {setAdminFeedback} from './admin-feedback';
import {initMediaPicker} from './media-picker';

export function initPostEditor(){
 const form=document.querySelector<HTMLFormElement>('#post-form');if(!form)return;
 const source=form.querySelector<HTMLTextAreaElement>('#source-editor')!,field=form.querySelector<HTMLTextAreaElement>('#content-field')!;
 const title=form.querySelector<HTMLInputElement>('#post-title')!,status=form.querySelector<HTMLSelectElement>('[name="status"]')!,save=form.querySelector<HTMLButtonElement>('#save-post')!,saveLabel=form.querySelector<HTMLElement>('#save-label')!;
 const state=document.querySelector<HTMLElement>('#save-state')!,error=document.querySelector<HTMLElement>('#editor-error')!;
 let mode='visual',dirty=false,saving=false,leaving=false;
 const host=form.querySelector<HTMLElement>('#pell-editor')!;
 const actions=[
  {name:'bold',title:'Kalın'}, {name:'italic',title:'İtalik'},
  {name:'underline',title:'Altı çizili'}, {name:'strikethrough',title:'Üstü çizili'},
  {name:'heading2',title:'Alt başlık'}, {name:'paragraph',title:'Paragraf'},
  {name:'quote',title:'Alıntı'}, {name:'olist',title:'Numaralı liste'},
  {name:'ulist',title:'Madde listesi'}, {name:'code',title:'Kod'},
  {name:'line',title:'Yatay çizgi'},
  {name:'link',title:'Bağlantı',result:()=>{
   const url=window.prompt('Bağlantı adresi');if(!url)return;
   if(!/^(https?:\/\/|mailto:|tel:|\/(?!\/)|#)/i.test(url.trim())){setAdminFeedback(error,'Geçerli bir bağlantı adresi gir.','error');return;}
   exec('createLink',url.trim());changed();
  }},
  {name:'image',title:'Görsel ekle',result:()=>{}},
  {name:'clear',title:'Biçimlendirmeyi temizle',result:()=>{exec('removeFormat');changed();}}
 ];
 const pell=init({element:host,defaultParagraphSeparator:'p',onChange:()=>changed(),actions:actions.map(action=>({...action,icon:pellIcons[action.name]}))});
 const visual=pell.content as HTMLElement;
 visual.id='visual-editor';visual.classList.add('prose','visual-editor');
 visual.setAttribute('role','textbox');visual.setAttribute('aria-multiline','true');
 visual.setAttribute('aria-label',form.dataset.pageEditor?'Sayfa içeriği':'Haber içeriği');visual.dataset.placeholder='Hikayeni anlatmaya başla...';
 visual.innerHTML=field.value;
 const formatting=host.querySelector<HTMLElement>('.pell-actionbar')!;
 formatting.setAttribute('role','group');formatting.setAttribute('aria-label','Metin biçimi');
 formatting.querySelectorAll<HTMLButtonElement>('button').forEach((button,index)=>{
  if(actions[index].name==='image')button.dataset.mediaTarget='content';
  button.setAttribute('aria-label',button.title);
  button.addEventListener('mousedown',event=>event.preventDefault());
  button.addEventListener('click',()=>changed());
 });
 const tools=document.createElement('div');tools.className='pell-tools';
 tools.append(...formatting.querySelectorAll('button'));
 formatting.append(tools,form.querySelector<HTMLElement>('.editor-modes')!);
 host.append(source);
 initEditorTooltips(formatting);
 function editorHtml(){const copy=visual.cloneNode(true) as HTMLElement;serializeEditorEmbeds(copy);serializeEditorAlbums(copy);copy.querySelectorAll('.editor-media-selection').forEach(n=>n.classList.remove('editor-media-selection'));copy.querySelectorAll('.arena-image-reveal,[data-slot="skeleton"]').forEach(n=>n.remove());copy.querySelectorAll('[data-image-loading]').forEach(n=>n.removeAttribute('data-image-loading'));return copy.innerHTML;}
 function syncContent(){field.value=mode==='source'?source.value:editorHtml();}
 function snapshot(){syncContent();return JSON.stringify([...new FormData(form).entries()]);}
 const initial=snapshot();
 function sourceText(){const doc=new DOMParser().parseFromString(source.value,'text/html');doc.querySelectorAll('br,p,div,h1,h2,h3,h4,h5,h6,li,blockquote,pre,tr').forEach(node=>node.append(doc.createTextNode(' ')));return doc.body.textContent||'';}
 function count(){const text=mode==='source'?sourceText():visual.innerText;form!.querySelector('#word-count')!.textContent=text.trim().split(/\s+/).filter(Boolean).length+' kelime';}
 function actionLabel(){saveLabel.textContent=saving?'Kaydediliyor…':status.value==='published'?(form!.dataset.published==='true'?'Güncelle':'Yayınla'):'Taslağı kaydet';const hint=form!.querySelector('#publish-hint');if(hint)hint.textContent=status.value==='published'?'Değişiklikler kaydettiğinde sitede görünür.':'Taslak sitede görünmez.';}
 function resizeSource(){if(source.hidden)return;source.style.height='auto';source.style.height=source.scrollHeight+'px';}
 window.addEventListener('resize',resizeSource);
 function changed(){resizeSource();dirty=snapshot()!==initial;if(!saving)setAdminFeedback(state,dirty?'Kaydedilmemiş değişiklikler var.':'Değişiklik yok.');count();actionLabel();}
 form.addEventListener('input',changed);form.addEventListener('change',changed);
 title.addEventListener('keydown',event=>{if(event.key==='Enter')event.preventDefault();});
 title.addEventListener('input',()=>{title.value=title.value.replace(/[\r\n]+/g,' ');});
 form.querySelectorAll<HTMLButtonElement>('[data-mode]').forEach(button=>button.addEventListener('click',()=>{
  const next=button.dataset.mode!;if(next===mode)return;
  if(next==='source'){source.value=editorHtml();source.hidden=false;visual.hidden=true;}else{visual.innerHTML=source.value;visual.hidden=false;source.hidden=true;}
  mode=next;resizeSource();tools.querySelectorAll<HTMLButtonElement>('button').forEach(b=>b.disabled=mode==='source');form!.querySelectorAll<HTMLButtonElement>('[data-mode]').forEach(b=>{const selected=b.dataset.mode===mode;b.classList.toggle('selected',selected);b.setAttribute('aria-pressed',String(selected));});count();
 }));
 initEditorTables(visual,changed);
 initEditorAlbums(visual,changed);
 initEditorPreviews(visual);
 initEditorMedia({visual,source,getMode:()=>mode,onChange:changed});
 initMediaPicker({visual,source,getMode:()=>mode,onInsert:changed});
 window.addEventListener('pageshow',event=>{if(event.persisted)leaving=false;});
 initUnsavedNavigation({isDirty:()=>dirty||saving,isLeaving:()=>leaving,allowLeave:()=>{leaving=true;}});
 document.addEventListener('keydown',event=>{if((event.ctrlKey||event.metaKey)&&event.key.toLowerCase()==='s'){event.preventDefault();if(!saving)form!.requestSubmit();}});
 // Retain the editor and its unsaved state on validation, session, or network errors.
 form.addEventListener('submit',async event=>{
  event.preventDefault();if(saving)return;
  syncContent();const text=new DOMParser().parseFromString(field.value,'text/html').body.textContent?.trim();
  if(!text){setAdminFeedback(error,'Kaydetmek için habere içerik ekle.','error');notifyAdmin('Kaydetmek için habere içerik ekle.','error');error.focus();(mode==='source'?source:visual).focus();return;}
  const payload=new FormData(form!);saving=true;save.disabled=true;form!.inert=true;form!.setAttribute('aria-busy','true');error.hidden=true;setAdminFeedback(state,'Kaydediliyor…','loading');actionLabel();
  try{
   const response=await fetch(form!.getAttribute('action')!,{method:'POST',body:payload,headers:{Accept:'application/json'},signal:AbortSignal.timeout(30000)});
   const result=await readAdminResult(response);
   if(!result.ok){if(result.conflict){const panel=document.querySelector<HTMLElement>('#editor-conflict');if(panel)panel.hidden=false;}throw new Error(result.message);}
   if(!result.saved||!result.location||!(form!.dataset.pageEditor?/^\/admin\/sayfalar\/\d+\?kaydedildi=1$/:/^\/admin\/duzenle\/\d+\?kaydedildi=1$/).test(result.location))throw new Error('Kayıt doğrulanamadı. Lütfen tekrar dene.');
   leaving=true;navigateAdminResult(result);
  }catch(cause){
   leaving=false;const message=adminFailure(cause);notifyAdmin(message,'error');setAdminFeedback(error,message,'error');error.focus();
   saving=false;save.disabled=false;form!.inert=false;form!.removeAttribute('aria-busy');setAdminFeedback(state,'Kaydedilemedi. Değişikliklerin bu sayfada duruyor.','error');actionLabel();
  }
 });
 document.querySelectorAll('#archive-post-form,#delete-post-form,#trash-page-form,#delete-page-form,[data-content-history-restore]').forEach(actionForm=>actionForm.addEventListener('admin:result',event=>{if((event as CustomEvent).detail.ok)leaving=true;}));
 document.querySelector('[data-download-editor-draft]')?.addEventListener('click',()=>{syncContent();const payload=JSON.stringify({format:'arenaturka-editor-draft-v1',fields:[...new FormData(form).entries()].filter(([key])=>key!=='csrf')},null,2);const url=URL.createObjectURL(new Blob([payload],{type:'application/json'}));const link=document.createElement('a');link.href=url;link.download='arenaturka-duzenleme.json';link.click();setTimeout(()=>URL.revokeObjectURL(url),10000);});
 count();actionLabel();
}
