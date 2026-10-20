import type {DestructiveConfirmation} from './admin-destructive';
export const ADMIN_CONFIRM_EVENT='admin:confirm-destructive';
export type TransferChoice={label?:string;placeholder?:string;hint?:string;options:{value:string;label:string}[];onSelect:(id:string)=>void};
export type ConfirmationOptions = DestructiveConfirmation & {transfer?:TransferChoice;kind?:'leave';cancelLabel?:string};
export type ConfirmationRequest = ConfirmationOptions & {resolve:(accepted:boolean)=>void; returnFocus:HTMLElement|null};
let pending=false;
// Synchronous event delivery fails closed until the shared React island is ready.
export function confirmDestructiveAction(options:ConfirmationOptions):Promise<boolean> {
 if(pending)return Promise.resolve(false);
 pending=true;
 return new Promise(resolve=>{
  let handled=false;
  const finish=(accepted:boolean)=>{pending=false;resolve(accepted);};
  const detail={...options,returnFocus:document.activeElement as HTMLElement|null,resolve:finish,claim:()=>{handled=true;}};
  document.dispatchEvent(new CustomEvent(ADMIN_CONFIRM_EVENT,{detail}));
  if(!handled)finish(false);
 });
}

import {destructiveConfirmation} from './admin-destructive';
// Capture before page-specific handlers and the generic POST adapter. The second
// submission reuses native validation and the original submitter exactly once.
export function initAdminConfirmations(){
 const approved=new WeakSet<HTMLFormElement>();
 const waiting=new WeakSet<HTMLFormElement>();
 document.addEventListener('submit',async event=>{
  const form=event.target;
  if(!(form instanceof HTMLFormElement)||event.defaultPrevented||form.method.toLowerCase()!=='post')return;
  const target=new URL(form.getAttribute('action')||location.href,location.href);
  if(target.origin!==location.origin||!['/api/manage','/api/maintenance'].includes(target.pathname))return;
  if(approved.delete(form))return;
  const submitter=(event as SubmitEvent).submitter as HTMLButtonElement|null;
  const data=new FormData(form,submitter);
  const confirmation=destructiveConfirmation(data,form.dataset.confirmResource);
  if(!confirmation&&data.get('action')!=='delete-errors')return;
  event.preventDefault();event.stopImmediatePropagation();
  if(waiting.has(form)||!confirmation)return;
  waiting.add(form);
  try{
   const transfer=form.querySelector<HTMLSelectElement>('select[data-transfer-member],select[data-transfer-category]');
   let transferTo='';
   const category=!!transfer?.hasAttribute('data-transfer-category');
   if(data.get('action')==='delete-member'&&!transfer)confirmation.description='Üyelik, Google bağlantısı ve açık oturumlar kalıcı olarak silinecek. Üyenin aktarılacak yazısı veya yorumu yok. Bu işlem geri alınamaz.';
   const accepted=await confirmDestructiveAction({...confirmation,...(transfer?{transfer:{...(category?{label:'Haberleri aktar',placeholder:'Hedef kategori seç',hint:transfer.options.length?'Tüm durumdaki haberler bu kategoriye taşınır. Silinen kategori varsayılan ise bu seçim yeni varsayılan olur.':'Son kategori silinemez. Önce başka bir kategori oluşturun.'}:{}),options:[...transfer.options].map(option=>({value:option.value,label:option.text})),onSelect:(id:string)=>{transferTo=id;}}}:{})});
   if(!accepted||!form.isConnected||JSON.stringify([...new FormData(form,submitter)])!==JSON.stringify([...data]))return;
   const consent=document.createElement('input');consent.type='hidden';consent.name='confirm';consent.value='yes';form.append(consent);
   const destination=document.createElement('input');destination.type='hidden';destination.name=category?'transfer_category_id':'transfer_to';destination.value=transferTo;
   if(transfer)form.append(destination);
   approved.add(form);
   try{form.requestSubmit(submitter);}finally{approved.delete(form);consent.remove();destination.remove();}
  }finally{waiting.delete(form);}
 },true);
}
