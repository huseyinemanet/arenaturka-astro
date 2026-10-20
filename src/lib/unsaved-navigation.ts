import {confirmDestructiveAction} from './admin-confirm';
import {initUnsavedHistory} from './unsaved-history';

type GuardOptions={isDirty:()=>boolean;isLeaving?:()=>boolean;allowLeave?:()=>void;description?:string};
type NavigationEvent=Event & {navigationType:string;hashChange:boolean;downloadRequest:string|null;formData:FormData|null;destination:{url:string;key:string;sameDocument?:boolean}};
type NavigationController=EventTarget & {traverseTo:(key:string)=>unknown};

export function initUnsavedNavigation(options:GuardOptions){
 const navigation=(window as Window & {navigation?:NavigationController}).navigation;
 let approved=false;
 const isLeaving=()=>approved||!!options.isLeaving?.();
 const blocked=()=>options.isDirty()&&!isLeaving();
 window.addEventListener('pageshow',()=>{approved=false;});
 let pending=false;
 async function requestLeave(proceed:()=>void){
  if(pending)return;
  pending=true;
  try{
   const accepted=await confirmDestructiveAction({kind:'leave',title:'Kaydedilmemiş değişiklikler',description:options.description||'Değişikliklerin kaydedilmedi. Ayrılırsan bu değişiklikler kaybolacak.',cancelLabel:'Sayfada kal',actionLabel:'Kaydetmeden ayrıl'});
   if(!accepted||isLeaving())return;
   approved=true;options.allowLeave?.();proceed();
  }finally{pending=false;}
 }
 const historyGuard=initUnsavedHistory({blocked,requestLeave});
 // The history guard owns same-document Back transitions. Reload retains the
 // browser's native protection; regular document navigation uses our dialog.
 navigation?.addEventListener('navigate',event=>{
  const next=event as NavigationEvent;
  if(!blocked()||!event.cancelable||next.destination.sameDocument||next.hashChange||next.downloadRequest!=null||next.formData||next.navigationType==='reload')return;
  const destination=new URL(next.destination.url,location.href);
  if(!['http:','https:'].includes(destination.protocol))return;
  event.preventDefault();
  void requestLeave(()=>{
   if(next.navigationType==='traverse')navigation.traverseTo(next.destination.key);
   else if(next.navigationType==='replace')location.replace(destination.href);
   else location.assign(destination.href);
  });
 });
 // Link capture works in browsers without Navigation API and for external links.
 document.addEventListener('click',event=>{
  if(event.defaultPrevented||event.button!==0||event.metaKey||event.ctrlKey||event.shiftKey||event.altKey||!blocked())return;
  const link=event.target instanceof Element?event.target.closest<HTMLAnchorElement>('a[href]'):null;
  if(!link||link.hasAttribute('download')||(link.target&&link.target!=='_self'))return;
  const destination=new URL(link.href,location.href);
  if(!['http:','https:'].includes(destination.protocol))return;
  if(destination.origin===location.origin&&destination.pathname===location.pathname&&destination.search===location.search&&destination.hash)return;
  event.preventDefault();event.stopImmediatePropagation();
  void requestLeave(()=>location.assign(destination.href));
 },true);
 window.addEventListener('beforeunload',event=>{if(blocked()){event.preventDefault();event.returnValue='';}});
 return historyGuard;
}
