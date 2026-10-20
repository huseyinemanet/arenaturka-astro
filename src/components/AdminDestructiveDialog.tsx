import {NativeSelect,NativeSelectOption} from './ui/native-select';
import {useEffect,useRef,useState} from 'react';
import {AlertDialog,AlertDialogAction,AlertDialogCancel,AlertDialogContent,AlertDialogDescription,AlertDialogFooter,AlertDialogHeader,AlertDialogMedia,AlertDialogTitle} from './ui/alert-dialog';
import {ADMIN_CONFIRM_EVENT,type ConfirmationRequest} from '../lib/admin-confirm';
import {IconTrashOutline12} from 'nucleo-ui-outline-12/components/IconTrashOutline12';

export default function AdminDestructiveDialog(){
 const [request,setRequest]=useState<ConfirmationRequest|null>(null);
 const [transferTo,setTransferTo]=useState('');
 const active=useRef<ConfirmationRequest|null>(null);
 const cancel=useRef<HTMLButtonElement>(null);
 const returnFocus=useRef<HTMLElement|null>(null);
 const finish=(accepted:boolean)=>{
  const current=active.current;if(!current)return;
  active.current=null;setRequest(null);current.resolve(accepted);
 };
 useEffect(()=>{
  const receive=(event:Event)=>{
   const detail=(event as CustomEvent<ConfirmationRequest & {claim:()=>void}>).detail;
   if(active.current)return;
   detail.claim();setTransferTo('');active.current=detail;returnFocus.current=detail.returnFocus;setRequest(detail);
  };
  const dismiss=()=>finish(false);
  document.addEventListener(ADMIN_CONFIRM_EVENT,receive);window.addEventListener('pagehide',dismiss);
  return ()=>{document.removeEventListener(ADMIN_CONFIRM_EVENT,receive);window.removeEventListener('pagehide',dismiss);active.current?.resolve(false);active.current=null;};
 },[]);
 return <AlertDialog open={!!request} onOpenChange={open=>{if(!open)finish(false);}}>
  <AlertDialogContent size="sm" initialFocus={cancel} finalFocus={returnFocus}>
   <AlertDialogHeader>
    {request?.kind!=='leave'&&<AlertDialogMedia className="bg-destructive/10 text-destructive"><IconTrashOutline12 aria-hidden="true"/></AlertDialogMedia>}
    <AlertDialogTitle className="m-0 break-words">{request?.title}</AlertDialogTitle>
    <AlertDialogDescription className="m-0 break-words">{request?.description}</AlertDialogDescription>
   </AlertDialogHeader>
   {request?.transfer&&<div className="grid min-w-0 gap-2 text-left [&>[data-slot=native-select-wrapper]]:w-full [&>[data-slot=native-select-wrapper]]:min-w-0">
    <label htmlFor="delete-transfer-member" className="text-sm font-medium">{request.transfer.label||'Yazı ve yorumları aktar'}</label>
    <NativeSelect id="delete-transfer-member" value={transferTo} onChange={event=>setTransferTo(event.target.value)} aria-describedby="delete-transfer-hint" className="w-full min-w-0 max-w-full text-base sm:text-sm">
     <NativeSelectOption value="">{request.transfer.placeholder||'Hedef üye seç'}</NativeSelectOption>
     {request.transfer.options.map(option=><NativeSelectOption key={option.value} value={option.value}>{option.label}</NativeSelectOption>)}
    </NativeSelect>
    <p id="delete-transfer-hint" className="m-0 text-sm text-muted-foreground">{request.transfer.hint||(request.transfer.options.length?'Tüm durumdaki yazı ve yorumların yazarlığı bu üyeye geçer.':'Aktarım için başka bir üye bulunmuyor. Silme işlemi yapılamaz.')}</p>
   </div>}
   <AlertDialogFooter>
    <AlertDialogCancel ref={cancel}>{request?.cancelLabel||'Vazgeç'}</AlertDialogCancel>
    <AlertDialogAction variant={request?.kind==='leave'?'default':'destructive'} disabled={!!request?.transfer&&!transferTo} onClick={()=>{if(request?.transfer){if(!transferTo)return;request.transfer.onSelect(transferTo);}finish(true);}}>{request?.actionLabel}</AlertDialogAction>
   </AlertDialogFooter>
  </AlertDialogContent>
 </AlertDialog>;
}
