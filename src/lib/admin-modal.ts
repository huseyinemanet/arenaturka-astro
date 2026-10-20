// Keep the keyboard cycle inside native management dialogs, including reverse Tab.
export function initAdminModal(dialog:HTMLDialogElement){
 dialog.addEventListener('keydown',event=>{
  if(event.key!=='Tab'||!dialog.open||event.altKey||event.ctrlKey||event.metaKey)return;
  const controls=Array.from(dialog.querySelectorAll<HTMLElement>('button,[href],input,select,textarea,summary,[tabindex]')).filter(el=>el.tabIndex>=0&&!el.matches(':disabled')&&!el.closest('[hidden],[inert]')&&el.getClientRects().length>0&&getComputedStyle(el).visibility!=='hidden');
  const first=controls[0],last=controls.at(-1),active=document.activeElement;
  if(!first){event.preventDefault();dialog.focus();return;}
  if(event.shiftKey&&(active===first||!dialog.contains(active))){event.preventDefault();last!.focus();}
  else if(!event.shiftKey&&(active===last||!dialog.contains(active))){event.preventDefault();first.focus();}
 });
}
