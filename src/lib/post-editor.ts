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
import {cleanHtml,contentText,plain} from './content-html.mjs';

export function initPostEditor(){
 const form=document.querySelector<HTMLFormElement>('#post-form');if(!form)return;
 const source=form.querySelector<HTMLTextAreaElement>('#source-editor')!,field=form.querySelector<HTMLTextAreaElement>('#content-field')!;
 const title=form.querySelector<HTMLInputElement>('#post-title')!,status=form.querySelector<HTMLSelectElement>('[name="status"]')!,save=form.querySelector<HTMLButtonElement>('#save-post')!,saveLabel=form.querySelector<HTMLElement>('#save-label')!;
 const state=document.querySelector<HTMLElement>('#save-state')!,error=document.querySelector<HTMLElement>('#editor-error')!;
 let mode='visual',dirty=false,saving=false,leaving=false;
 const contentName=form.dataset.pageEditor?'Sayfa içeriği':'Haber içeriği';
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
   if(!/^(https?:\/\/|mailto:|tel:|\/(?![\/\\])|#)/i.test(url.trim())){setAdminFeedback(error,'Geçerli bir bağlantı adresi gir.','error');return;}
   const address=url.trim();
   if(getSelection()?.isCollapsed){
    const link=document.createElement('a');
    link.setAttribute('href',address);
    link.textContent=address;
    exec('insertHTML',link.outerHTML);
   }else{
    exec('createLink',address);
   }
  }},
  {name:'image',title:'Görsel ekle',result:()=>{}},
  {name:'clear',title:'Biçimlendirmeyi temizle',result:()=>{exec('removeFormat');changed();}}
 ];
 const pell=init({element:host,defaultParagraphSeparator:'p',onChange:()=>changed(),actions:actions.map(action=>({...action,icon:pellIcons[action.name]}))});
 const visual=pell.content as HTMLElement;
 visual.id='visual-editor';visual.classList.add('prose','visual-editor');
 visual.setAttribute('role','textbox');visual.setAttribute('aria-multiline','true');
 visual.setAttribute('aria-label',contentName);
 visual.dataset.placeholder='Hikayeni anlatmaya başla...';
 const storedHtml=field.value;
 visual.innerHTML=cleanHtml(storedHtml);
 let visualRange:Range|null=null;
 let htmlBeforeSource='';
 function rememberSelection(){
  const selection=getSelection();
  if(selection?.rangeCount&&visual.contains(selection.anchorNode)&&visual.contains(selection.focusNode)){
   visualRange=selection.getRangeAt(0).cloneRange();
  }
 }
 function focusSelection(){
  const range=visualRange&&visual.contains(visualRange.commonAncestorContainer)?visualRange:document.createRange();
  if(range!==visualRange){range.selectNodeContents(visual);range.collapse(false);}
  visual.focus();
  const selection=getSelection();
  selection?.removeAllRanges();
  selection?.addRange(range);
 }
 const toggleCommands=new Map([
  ['bold','bold'],['italic','italic'],['underline','underline'],['strikethrough','strikeThrough'],
 ]);
 const toggleButtons=new Map<HTMLButtonElement,string>();
 function updateFormatting(){
  const selection=getSelection();
  const inEditor=mode==='visual'&&!!selection&&visual.contains(selection.anchorNode)&&visual.contains(selection.focusNode);
  for(const [button,command] of toggleButtons){
   const pressed=inEditor&&document.queryCommandState(command);
   button.setAttribute('aria-pressed',String(pressed));
   button.classList.toggle('pell-button-selected',pressed);
  }
 }
 document.addEventListener('selectionchange',()=>{
  rememberSelection();
  updateFormatting();
 });
 const formatting=host.querySelector<HTMLElement>('.pell-actionbar')!;
 formatting.setAttribute('role','group');formatting.setAttribute('aria-label','Metin biçimi');
 formatting.querySelectorAll<HTMLButtonElement>('button').forEach((button,index)=>{
  if(actions[index].name==='image')button.dataset.mediaTarget='content';
  button.setAttribute('aria-label',button.title);
  button.addEventListener('mousedown',event=>event.preventDefault());
  const command=toggleCommands.get(actions[index].name);
  if(command){
   toggleButtons.set(button,command);
   button.setAttribute('aria-pressed','false');
  }
  if(actions[index].name==='image')return;
  const execute=button.onclick;
  button.onclick=event=>{
   rememberSelection();
   focusSelection();
   execute?.call(button,event);
   rememberSelection();
   updateFormatting();
   changed();
  };
 });
 const tools=document.createElement('div');tools.className='pell-tools';
 tools.append(...formatting.querySelectorAll('button'));
 formatting.append(tools,form.querySelector<HTMLElement>('.editor-modes')!);
 host.append(source);
 initEditorTooltips(formatting);
 function editorHtml(){const copy=visual.cloneNode(true) as HTMLElement;serializeEditorEmbeds(copy);serializeEditorAlbums(copy);copy.querySelectorAll('.editor-media-selection').forEach(n=>n.classList.remove('editor-media-selection'));copy.querySelectorAll('.arena-image-reveal,[data-slot="skeleton"]').forEach(n=>n.remove());copy.querySelectorAll('[data-image-loading]').forEach(n=>n.removeAttribute('data-image-loading'));return copy.innerHTML;}
 const initialVisualHtml=editorHtml();
 function syncContent(){
  const html=mode==='source'?source.value:editorHtml();
  field.value=html===initialVisualHtml?storedHtml:html;
 }
 function snapshot(){syncContent();return JSON.stringify([...new FormData(form).entries()]);}
 const initial=snapshot();
 const wordCount=form.querySelector('#word-count')!;
 let countedHtml:string|undefined;
 function count(html:string){
  if(html===countedHtml)return;
  countedHtml=html;
  const text=contentText(html);
  wordCount.textContent=(text?text.split(' ').length:0)+' kelime';
 }
 function actionLabel(){saveLabel.textContent=saving?'Kaydediliyor…':status.value==='published'?(form!.dataset.published==='true'?'Güncelle':'Yayınla'):'Taslağı kaydet';const hint=form!.querySelector('#publish-hint');if(hint)hint.textContent=status.value==='published'?'Değişiklikler kaydettiğinde sitede görünür.':'Taslak sitede görünmez.';}
 function resizeSource(){if(source.hidden)return;source.style.height='auto';source.style.height=source.scrollHeight+'px';}
 window.addEventListener('resize',resizeSource);
 function changed(){
  resizeSource();
  const nextDirty=snapshot()!==initial;
  if(!saving&&nextDirty!==dirty)setAdminFeedback(state,nextDirty?'Kaydedilmemiş değişiklikler var.':'Değişiklik yok.');
  dirty=nextDirty;
  count(field.value);
  actionLabel();
 }
 form.addEventListener('input',event=>{
  if(event.target===title||event.target===source||event.target===visual)error.hidden=true;
  if(event.target!==visual)changed(); // Pell already reports visual input.
 });
 form.addEventListener('change',changed);
 title.addEventListener('keydown',event=>{if(event.key==='Enter'&&!event.isComposing&&event.keyCode!==229)event.preventDefault();});
 form.querySelectorAll<HTMLButtonElement>('[data-mode]').forEach(button=>button.addEventListener('click',()=>{
  const next=button.dataset.mode!;if(next===mode)return;
  if(next==='source'){
   rememberSelection();
   media.clearSelection();
   htmlBeforeSource=editorHtml();
   source.value=htmlBeforeSource;
  }else if(source.value!==htmlBeforeSource){
   visual.innerHTML=cleanHtml(source.value);
   visualRange=null;
  }
  mode=next;
  source.hidden=next!=='source';
  visual.hidden=next!=='visual';
  tools.querySelectorAll<HTMLButtonElement>('button').forEach(button=>button.disabled=next==='source');
  form.querySelectorAll<HTMLButtonElement>('[data-mode]').forEach(button=>{
   const selected=button.dataset.mode===mode;
   button.classList.toggle('selected',selected);
   button.setAttribute('aria-pressed',String(selected));
  });
  changed();
  if(next==='source')source.focus();else focusSelection();
  updateFormatting();
 }));
 initEditorTables(visual,changed);
 initEditorAlbums(visual,changed);
 initEditorPreviews(visual);
 const media=initEditorMedia({visual,source,getMode:()=>mode,onChange:changed});
 visual.addEventListener('paste',event=>{
  const html=event.clipboardData?.getData('text/html');
  if(event.defaultPrevented||!html)return;
  event.preventDefault();
  const sanitized=cleanHtml(html);
  if(sanitized)exec('insertHTML',sanitized);
  else exec('insertText',event.clipboardData?.getData('text/plain')||'');
 });
 initMediaPicker({visual,source,getMode:()=>mode,onInsert:changed});
 window.addEventListener('pageshow',event=>{if(event.persisted)leaving=false;});
 initUnsavedNavigation({isDirty:()=>dirty||saving,isLeaving:()=>leaving,allowLeave:()=>{leaving=true;}});
 form.addEventListener('keydown',event=>{
  if(event.defaultPrevented||event.isComposing||event.altKey||!(event.ctrlKey||event.metaKey)||event.key.toLowerCase()!=='s')return;
  // Dialogs rendered in a React portal can still bubble through React's tree.
  if(!(event.target instanceof HTMLElement)||!form.contains(event.target)||event.target.closest('[role="dialog"]'))return;
  event.preventDefault();
  if(!event.repeat&&!saving)form.requestSubmit(save);
 });
 // Retain the editor and its unsaved state on validation, session, or network errors.
 form.addEventListener('submit',async event=>{
  event.preventDefault();if(saving)return;
  syncContent();
  const invalidField=!title.value.trim()?title:!plain(cleanHtml(field.value))?(mode==='source'?source:visual):null;
  if(invalidField){
   const message=invalidField===title?'Kaydetmek için başlık gir.':contentName+' boş bırakılamaz.';
   setAdminFeedback(error,message,'error');
   invalidField.focus();
   return;
  }
  const payload=new FormData(form!);saving=true;save.disabled=true;form!.inert=true;form!.setAttribute('aria-busy','true');error.hidden=true;setAdminFeedback(state,'Kaydediliyor…','loading');actionLabel();
  try{
   const response=await fetch(form!.getAttribute('action')!,{method:'POST',body:payload,headers:{Accept:'application/json'},signal:AbortSignal.timeout(30000)});
   const result=await readAdminResult(response);
   const conflict=document.querySelector<HTMLElement>('#editor-conflict');
   if(conflict)conflict.hidden=!result.conflict;
   if(!result.ok)throw new Error(result.message);
   if(!result.saved||!result.location||!(form!.dataset.pageEditor?/^\/admin\/sayfalar\/\d+\?kaydedildi=1$/:/^\/admin\/duzenle\/\d+\?kaydedildi=1$/).test(result.location))throw new Error('Kayıt doğrulanamadı. Lütfen tekrar dene.');
   leaving=true;navigateAdminResult(result);
  }catch(cause){
   leaving=false;const message=adminFailure(cause);notifyAdmin(message,'error');setAdminFeedback(error,message,'error');error.focus();
   saving=false;save.disabled=false;form!.inert=false;form!.removeAttribute('aria-busy');setAdminFeedback(state,'Kaydedilemedi. Değişikliklerin bu sayfada duruyor.','error');actionLabel();
  }
 });
 document.querySelectorAll('#archive-post-form,#delete-post-form,#trash-page-form,#delete-page-form,[data-content-history-restore]').forEach(actionForm=>actionForm.addEventListener('admin:result',event=>{if((event as CustomEvent).detail.ok)leaving=true;}));
 document.querySelector('[data-download-editor-draft]')?.addEventListener('click',()=>{syncContent();const payload=JSON.stringify({format:'arenaturka-editor-draft-v1',fields:[...new FormData(form).entries()].filter(([key])=>key!=='csrf')},null,2);const url=URL.createObjectURL(new Blob([payload],{type:'application/json'}));const link=document.createElement('a');link.href=url;link.download='arenaturka-duzenleme.json';link.click();setTimeout(()=>URL.revokeObjectURL(url),10000);});
 field.required=false;
 form.querySelector<HTMLElement>('#content-fallback')!.hidden=true;
 host.hidden=false;
 count(field.value);
 actionLabel();
}
