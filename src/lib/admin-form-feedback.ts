export function fieldMessage(field:HTMLInputElement|HTMLSelectElement|HTMLTextAreaElement){
 const validity=field.validity;
 if(validity.valueMissing)return field instanceof HTMLInputElement&&field.type==='checkbox'?'Devam etmek için bu alanı onaylayın.':field instanceof HTMLInputElement&&field.type==='file'?'Bir dosya seçin.':'Bu alanı doldurun.';
 if(validity.rangeUnderflow)return `En az ${field.getAttribute('min')} girin.`;
 if(validity.rangeOverflow)return `En fazla ${field.getAttribute('max')} girin.`;
 if(validity.typeMismatch)return field.getAttribute('type')==='email'?'Geçerli bir e-posta adresi girin.':'Geçerli bir adres girin.';
 if(validity.tooShort)return `En az ${field.getAttribute('minlength')} karakter girin.`;
 if(validity.tooLong)return `En fazla ${field.getAttribute('maxlength')} karakter girin.`;
 if(validity.badInput||validity.stepMismatch)return 'Geçerli bir sayı girin.';
 return validity.customError?field.validationMessage:'Bu alanı kontrol edin.';
}
export function initAdminFormFeedback(root:ParentNode=document){
 root.querySelectorAll<HTMLFormElement>('.admin-surface form').forEach(form=>{
  if(form.hidden||form.dataset.fieldFeedbackReady)return;form.dataset.fieldFeedbackReady='true';let queued=false;
  form.addEventListener('invalid',event=>{
   const field=event.target as HTMLInputElement;if(!field.matches('[data-admin-field]'))return;
   event.preventDefault();field.setAttribute('aria-invalid','true');
   const errorId=field.id+'-validation';let error=document.getElementById(errorId);
   if(!error){error=document.createElement('p');error.id=errorId;error.className='admin-field-error';error.setAttribute('role','alert');const shell=field.closest('[data-slot="native-select-wrapper"]')||field;shell.after(error);}
   error.textContent=fieldMessage(field);error.hidden=false;
   const described=new Set((field.getAttribute('aria-describedby')||'').split(/\s+/).filter(Boolean));described.add(errorId);field.setAttribute('aria-describedby',[...described].join(' '));
   if(!queued){queued=true;queueMicrotask(()=>{queued=false;const first=form.querySelector<HTMLElement>('[data-admin-field][aria-invalid="true"]:invalid');if(first){for(let parent=first.parentElement;parent&&parent!==form;parent=parent.parentElement)if(parent instanceof HTMLDetailsElement)parent.open=true;first.focus();}});}
  },true);
  const clear=(event:Event)=>{const field=event.target as HTMLInputElement;if(!field.matches('[data-admin-field]')||!field.validity.valid)return;const error=document.getElementById(field.id+'-validation');if(error){error.hidden=true;error.textContent='';field.setAttribute('aria-describedby',(field.getAttribute('aria-describedby')||'').split(/\s+/).filter(id=>id!==error.id).join(' '));field.removeAttribute('aria-invalid');}};
  form.addEventListener('input',clear);form.addEventListener('change',clear);
  form.addEventListener('reset',()=>queueMicrotask(()=>{form.querySelectorAll<HTMLElement>('.admin-field-error[id$="-validation"]').forEach(error=>{error.hidden=true;error.textContent='';});form.querySelectorAll<HTMLElement>('[data-admin-field]').forEach(field=>{if(!field.getAttribute('aria-describedby')?.includes(field.id+'-validation'))return;field.setAttribute('aria-describedby',field.getAttribute('aria-describedby')!.split(/\s+/).filter(id=>id!==field.id+'-validation').join(' '));field.removeAttribute('aria-invalid');});}));
 });
}
