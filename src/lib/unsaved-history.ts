type HistoryGuardOptions={blocked:()=>boolean;requestLeave:(proceed:()=>void)=>Promise<void>};
const marker='__arenaUnsaved';

// A same-document entry lets Back reach our dialog before the browser unloads.
// Arm only after an edit, and keep exactly one extra entry across cancellations.
export function initUnsavedHistory({blocked,requestLeave}:HistoryGuardOptions){
 const history=window.history;
 if(!history)return {refresh:()=>{}};
 const previous=history.state?.[marker];
 const id=previous?.id||crypto.randomUUID();
 let armed=!!previous,baseState=history.state;
 const state=(side:'base'|'guard')=>({...baseState,[marker]:{id,side}});
 const current=()=>history.state?.[marker];
 function refresh(){
  if(armed){
   // Normalize a restored base entry without displaying a leave dialog on entry.
   if(current()?.id===id&&current()?.side==='base')history.pushState(state('guard'),'');
   return;
  }
  if(!blocked()||history.length<2)return;
  baseState=history.state;
  history.replaceState(state('base'),'');history.pushState(state('guard'),'');armed=true;
 }
 window.addEventListener('popstate',()=>{
  if(!armed||current()?.id!==id||current()?.side!=='base')return;
  if(!blocked()){history.go(-1);return;}
  // Replace the forward guard entry instead of adding one on every cancellation.
  history.pushState(state('guard'),'');
  void requestLeave(()=>history.go(-2));
 });
 const afterEdit=()=>queueMicrotask(refresh);
 document.addEventListener('input',afterEdit);
 document.addEventListener('change',afterEdit);
 document.addEventListener('click',afterEdit);
 window.addEventListener('pageshow',refresh);
 refresh();
 return {refresh};
}
