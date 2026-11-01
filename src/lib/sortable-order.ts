import {initUnsavedNavigation} from './unsaved-navigation';
import {readAdminResult,adminFailure} from './admin-actions';
import {notifyAdmin} from './admin-toast';

import '../styles/sortable-order.css';
import type {AdminResult} from './admin-actions';

export function initSortableOrder(onSaved?:(result:AdminResult&{links?:{slug:string;title:string}[]})=>void){
 const body=document.querySelector<HTMLElement>('[data-sortable-list]');if(!body)return;
 const status=document.getElementById(body.dataset.sortStatus!)!;
 const handles=[...body.querySelectorAll<HTMLButtonElement>('[data-sort-handle]')];
 if(!handles.length)return;
 const rows=()=>[...body.querySelectorAll<HTMLElement>('[data-sortable-row]')];
 const ids=()=>rows().map(row=>Number(row.dataset.sortId));
 type RowBox={row:HTMLElement;top:number;height:number};
 const reducedMotion=window.matchMedia('(prefers-reduced-motion: reduce)');
 let before:number[]=[],active:HTMLElement|null=null,handle:HTMLButtonElement|null=null,saving=false,settling=false,keyboard=false,pointer:number|null=null,startY=0,lastY=0,moved=false,scrollFrame=0;
 let boxes:RowBox[]=[],fromIndex=0,toIndex=0,grabOffset=0,finishVersion=0;
 function announce(){if(active)status.textContent=`${handle?.getAttribute('aria-label')}: ${toIndex+1} / ${boxes.length}.`;}
 function restore(){const map=new Map(rows().map(row=>[Number(row.dataset.sortId),row]));before.forEach(id=>body.append(map.get(id)!));}
 function detachPointer(){cancelAnimationFrame(scrollFrame);const captured=pointer;pointer=null;if(handle&&captured!==null&&handle.hasPointerCapture(captured))handle.releasePointerCapture(captured);}
 function clearMotion(){
  body.classList.remove('is-sorting-list');
  boxes.forEach(({row})=>{row.style.transition='none';row.style.transform='';row.classList.remove('page-sort-shift','is-dragging','is-pointer-dragging','is-settling');});
  // Resolve the committed layout before restoring transitions.
  void body.offsetHeight;
  boxes.forEach(({row})=>row.style.removeProperty('transition'));
  handle?.setAttribute('aria-pressed','false');active=null;keyboard=false;settling=false;
 }
 function landingTop(){
  const target=boxes[toIndex];
  return toIndex>fromIndex?target.top+target.height-boxes[fromIndex].height:target.top;
 }
 function project(){
  const height=boxes[fromIndex].height;
  boxes.forEach(({row},index)=>{
   if(row===active)return;
   const offset=toIndex<fromIndex&&index>=toIndex&&index<fromIndex?height:toIndex>fromIndex&&index>fromIndex&&index<=toIndex?-height:0;
   row.style.transform=`translate3d(0,${offset}px,0)`;
  });
 }
 function lift(){
  moved=true;body.classList.add('is-sorting-list');active!.classList.add('is-dragging');
  if(!keyboard)active!.classList.add('is-pointer-dragging');
  boxes.forEach(({row})=>{if(row!==active)row.classList.add('page-sort-shift');});
  handle!.setAttribute('aria-pressed','true');
 }
 async function finish(commit:boolean,focus=true){
  if(!active||settling)return;
  const version=++finishVersion;settling=true;detachPointer();
  if(!commit)toIndex=fromIndex;
  project();active.classList.remove('is-pointer-dragging');active.classList.add('is-settling');
  active.style.transform=`translate3d(0,${landingTop()-boxes[fromIndex].top}px,0)`;
  if(!reducedMotion.matches)await new Promise<void>(resolve=>window.setTimeout(resolve,180));
  if(version!==finishVersion)return;
  if(commit){const ordered=boxes.map(box=>box.row),[row]=ordered.splice(fromIndex,1);ordered.splice(toIndex,0,row);ordered.forEach(item=>body.append(item));}
  clearMotion();
  if(focus)handle?.focus({preventScroll:true});
  if(commit)void save();else status.textContent='Sıralama iptal edildi.';
 }
 async function save(){
  const order=ids();if(JSON.stringify(order)===JSON.stringify(before))return;
  saving=true;navigationGuard.refresh();handles.forEach(button=>button.disabled=true);body.setAttribute('aria-busy','true');status.textContent='Sıralama kaydediliyor.';
  const data=new FormData();data.set('action',body.dataset.sortAction!);data.set('csrf',body.dataset.csrf!);data.set('order',JSON.stringify(order));data.set('previous',JSON.stringify(before));
  try{
   const result=await readAdminResult(await fetch('/api/manage',{method:'POST',body:data,headers:{Accept:'application/json'},signal:AbortSignal.timeout(30000)})) as Awaited<ReturnType<typeof readAdminResult>>&{links?:{slug:string;title:string}[]};
   if(!result.ok)throw new Error(result.message);
   // The write is complete before a callback navigates to refreshed rows.
   saving=false;status.textContent=result.message;
   if(onSaved)onSaved(result);else notifyAdmin(result.message);
  }catch(error){restore();status.textContent=adminFailure(error);notifyAdmin(status.textContent,'error');}
  finally{saving=false;body.removeAttribute('aria-busy');handles.forEach(button=>button.disabled=false);handle?.focus();}
 }
 function begin(button:HTMLButtonElement){
  before=ids();handle=button;active=button.closest<HTMLElement>('[data-sortable-row]')!;moved=false;
  boxes=rows().map(row=>{const rect=row.getBoundingClientRect();return {row,top:rect.top+window.scrollY,height:rect.height};});
  fromIndex=toIndex=boxes.findIndex(box=>box.row===active);
 }
 function position(y:number){
  if(!active||settling)return;
  const top=y+window.scrollY-grabOffset,center=top+boxes[fromIndex].height/2;
  const next=boxes.filter(box=>box.row!==active&&center>box.top+box.height/2).length;
  active.style.transform=`translate3d(0,${top-boxes[fromIndex].top}px,0)`;
  if(next!==toIndex){toIndex=next;project();announce();}
 }
 function autoScroll(){
  if(pointer===null||!moved)return;
  const delta=lastY<64?-12:lastY>window.innerHeight-64?12:0;
  if(delta){window.scrollBy(0,delta);position(lastY);}
  scrollFrame=requestAnimationFrame(autoScroll);
 }
 handles.forEach(button=>{
  button.addEventListener('click',event=>event.preventDefault());
  button.addEventListener('pointerdown',event=>{
   if(saving||active||settling||event.button!==0)return;
   event.preventDefault();begin(button);pointer=event.pointerId;startY=lastY=event.clientY;grabOffset=event.clientY-active!.getBoundingClientRect().top;button.setPointerCapture(pointer);button.focus();
  });
  button.addEventListener('pointermove',event=>{
   if(pointer!==event.pointerId||!active||settling)return;
   lastY=event.clientY;
   if(!moved&&Math.abs(lastY-startY)<5)return;
   if(!moved){lift();scrollFrame=requestAnimationFrame(autoScroll);}
   position(lastY);
  });
  button.addEventListener('pointerup',event=>{
   if(pointer!==event.pointerId||settling)return;
   if(!moved){detachPointer();clearMotion();return;}
   position(event.clientY);void finish(true);
  });
  const cancel=()=>{if(pointer!==null&&!settling)void finish(false);};
  button.addEventListener('pointercancel',cancel);button.addEventListener('lostpointercapture',cancel);
  button.addEventListener('blur',()=>queueMicrotask(()=>{if(keyboard&&active&&handle===button&&!settling&&document.activeElement!==button)void finish(false,false);}));
  button.addEventListener('keydown',event=>{
   if(saving||settling)return;
   if(event.key==='Escape'&&active){event.preventDefault();void finish(false);return;}
   if(pointer!==null)return;
   if(event.key===' '||event.key==='Enter'){
    event.preventDefault();if(!active){begin(button);keyboard=true;lift();announce();}else if(keyboard&&handle===button)void finish(true);return;
   }
   if(keyboard&&active&&handle===button&&['ArrowUp','ArrowDown'].includes(event.key)){
    event.preventDefault();const next=toIndex+(event.key==='ArrowUp'?-1:1);
    if(next>=0&&next<boxes.length){toIndex=next;project();active.style.transform=`translate3d(0,${landingTop()-boxes[fromIndex].top}px,0)`;active.scrollIntoView({block:'nearest',behavior:'instant'});announce();}
   }
  });
 });
 window.addEventListener('resize',()=>{if(active&&!settling)void finish(false,false);});
 window.addEventListener('blur',()=>{if(active&&!settling)void finish(false,false);});
 const navigationGuard=initUnsavedNavigation({isDirty:()=>saving,description:'Sıralama hala kaydediliyor. Ayrılırsan kayıt sonucunu doğrulayamayabilirsin.'});
 window.addEventListener('pagehide',()=>{finishVersion++;detachPointer();if(active)clearMotion();});
}
