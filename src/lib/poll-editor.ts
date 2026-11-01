import {initUnsavedNavigation} from './unsaved-navigation';
import {setAdminFeedback} from './admin-feedback';
export function initPollEditor(){
 const form=document.querySelector<HTMLFormElement>('#poll-form');if(!form)return;
 const list=form.querySelector<HTMLElement>('#poll-options')!,add=form.querySelector<HTMLButtonElement>('#poll-add-option'),question=form.querySelector<HTMLTextAreaElement>('#poll-question')!;
 const mode=form.querySelector<HTMLSelectElement>('#poll-duration-mode')!,fields=form.querySelector<HTMLElement>('#poll-duration-fields')!;
 const error=document.querySelector<HTMLElement>('#poll-editor-error')!,state=document.querySelector<HTMLElement>('#poll-save-state')!;
 const initialEnd=form.querySelector<HTMLInputElement>('#poll-end-date')?.value;
 const initialEndsAt=(form.elements.namedItem('ends_at') as HTMLInputElement).value;
 let dirty=false;
 const mark=()=>{dirty=true;setAdminFeedback(state,'Kaydedilmemiş değişiklikler var.');document.querySelector('#poll-question-count')!.textContent=String(question.value.length);};
 const sync=()=>{
  const rows=[...list.querySelectorAll<HTMLElement>('.poll-option-row')];
  rows.forEach((row,index)=>{
   row.querySelector('.poll-option-label')!.textContent='Seçenek '+(index+1);
   row.querySelectorAll<HTMLButtonElement>('[data-option-action]').forEach(button=>{
    const action=button.dataset.optionAction;
    button.disabled=action==='up'?index===0:action==='down'?index===rows.length-1:rows.length<=2;
    button.setAttribute('aria-label','Seçenek '+(index+1)+(action==='up'?' yukarı taşı':action==='down'?' aşağı taşı':' sil'));
   });
  });
  if(add)add.disabled=rows.length>=10;
  const hidden=mode.value==='1';fields.hidden=hidden;fields.querySelectorAll<HTMLInputElement>('input').forEach(input=>input.disabled=hidden);
 };
 form.addEventListener('input',mark);form.addEventListener('change',()=>{mark();sync();});
 add?.addEventListener('click',()=>{
  if(list.children.length>=10)return;
  const row=list.firstElementChild!.cloneNode(true) as HTMLElement;
  const input=row.querySelector('input')!;input.value='';input.removeAttribute('id');input.removeAttribute('aria-labelledby');
  row.querySelector('label')?.removeAttribute('for');
  // Enhanced server fields have caption IDs; cloned captions must not duplicate them.
  row.querySelectorAll('[id]').forEach(node=>node.removeAttribute('id'));
  list.append(row);sync();mark();input.focus();
 });
 list.addEventListener('click',event=>{
  const button=(event.target as HTMLElement).closest<HTMLButtonElement>('[data-option-action]');if(!button||button.disabled)return;
  const row=button.closest<HTMLElement>('.poll-option-row')!,action=button.dataset.optionAction;
  const focus=row.nextElementSibling||row.previousElementSibling;
  if(action==='up'&&row.previousElementSibling)row.previousElementSibling.before(row);
  if(action==='down'&&row.nextElementSibling)row.nextElementSibling.after(row);
  if(action==='remove'){row.remove();focus?.querySelector('input')?.focus();}else row.querySelector('input')?.focus();
  sync();mark();document.querySelector('#poll-option-announcement')!.textContent=action==='remove'?'Seçenek silindi.':'Seçenek sırası değiştirildi.';
 });
 form.addEventListener('submit',event=>{
  const data=form.elements.namedItem('options') as HTMLInputElement;
  data.value=JSON.stringify([...list.querySelectorAll<HTMLInputElement>('.poll-option-input')].map(input=>input.value));
  const end=form.querySelector<HTMLInputElement>('#poll-end-date');
  const duration=form.elements.namedItem('duration_seconds') as HTMLInputElement;
  if(end){
   const time=form.querySelector<HTMLInputElement>('#poll-end-time');
   if(time&&end.value)end.value=time.value?end.value.slice(0,10)+'T'+time.value:'';
   (form.elements.namedItem('ends_at') as HTMLInputElement).value=end.value===initialEnd?initialEndsAt:end.value?String(Date.parse(end.value+':00+03:00')/1000):'';
   if(mode.value==='0'&&!end.value){event.preventDefault();setAdminFeedback(error,'Bir bitiş zamanı seç.','error');error.focus();}
  }else duration.value=String(Number(form.querySelector<HTMLInputElement>('#poll-days')!.value)*86400+Number(form.querySelector<HTMLInputElement>('#poll-hours')!.value)*3600+Number(form.querySelector<HTMLInputElement>('#poll-minutes')!.value)*60);
 });
 // The shared action adapter preserves the form on failure and dispatches before navigation.
 document.querySelectorAll('form').forEach(actionForm=>actionForm.addEventListener('admin:result',event=>{
  const result=(event as CustomEvent).detail;
  if(result.ok){dirty=false;setAdminFeedback(state,'Tüm değişiklikler kaydedildi.','success');}
  else if(event.target===form&&result.message){setAdminFeedback(error,result.message,'error');error.focus();}
 }));
 initUnsavedNavigation({isDirty:()=>dirty});
 sync();
}
