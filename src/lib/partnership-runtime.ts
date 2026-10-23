import {partnershipFieldError,formatPartnershipBudget,parsePartnershipBudget,formatPartnershipBudgetInput} from './partnership-validation.mjs';
export function initPartnershipForm(){
 const form=document.querySelector<HTMLFormElement>('[data-partnership-form]');if(!form||form.dataset.ready)return;form.dataset.ready='1';
 const steps=[...form.querySelectorAll<HTMLFieldSetElement>('[data-step]')],labels=[...form.querySelectorAll<HTMLElement>('[data-step-label]')];
 const back=form.querySelector<HTMLButtonElement>('[data-step-back]')!,next=form.querySelector<HTMLButtonElement>('[data-step-next]')!,submit=form.querySelector<HTMLButtonElement>('[data-step-submit]')!,count=form.querySelector<HTMLElement>('[data-step-count]')!;
 const date=form.elements.namedItem('date') as HTMLInputElement,flexible=form.elements.namedItem('flexible') as HTMLInputElement;let step=0;
 const syncDate=()=>{date.disabled=flexible.checked;date.required=!flexible.checked;};syncDate();flexible.addEventListener('change',syncDate);
 const review=()=>{
  const target=form.querySelector('[data-review]')!;target.replaceChildren();
  const data=new FormData(form),list=document.createElement('dl');
  for(const [name,label] of [['service','Hizmet'],['brand','Marka / proje'],['website','Web adresi'],['date','Tarih'],['brief','Çalışma'],['material_url','Belge'],['name','Yetkili'],['email','E-posta'],['budget','Bütçe']]){
   let value=String(data.get(name)||'').trim();
   if(name==='service')value=(form.elements.namedItem('service') as HTMLSelectElement).selectedOptions[0].textContent||'';
   if(name==='date'&&flexible.checked)value='Esnek';
   if(!value)continue;
   if(name==='budget')value=formatPartnershipBudget(value);
   if(name==='date'&&!flexible.checked&&/^\d{4}-\d{2}-\d{2}$/.test(value))value=new Intl.DateTimeFormat('tr-TR',{day:'numeric',month:'long',year:'numeric',timeZone:'UTC'}).format(new Date(value+'T12:00:00Z'));
   const row=document.createElement('div'),dt=document.createElement('dt'),dd=document.createElement('dd');row.className='partnership-review-row';
   const template=form.querySelector<HTMLTemplateElement>('[data-review-icon="'+name+'"]');
   if(template)dt.append(template.content.cloneNode(true));
   dt.append(document.createTextNode(label));dd.textContent=value;
   if(['website','material_url','email'].includes(name)){
    let href='';
    if(name==='email')href='mailto:'+encodeURIComponent(value);
    else{try{const url=new URL(value);if(['https:','http:'].includes(url.protocol)&&!url.username&&!url.password)href=url.href;}catch{}}
    if(href){const link=document.createElement('a');link.href=href;link.textContent=value;if(name!=='email'){link.target='_blank';link.rel='noopener noreferrer';}dd.replaceChildren(link);}
   }
   row.append(dt,dd);list.append(row);
  }
  target.append(list);
 };

 const show=(index:number,focus=true)=>{step=index;steps.forEach((s,i)=>s.hidden=i!==step);labels.forEach((l,i)=>{if(i===step)l.setAttribute('aria-current','step');else l.removeAttribute('aria-current');});back.hidden=step===0;next.hidden=step===2;submit.hidden=step!==2;count.textContent=`${step+1} / 3`;form.querySelectorAll<HTMLElement>('[data-edit-step]').forEach(b=>b.hidden=false);if(step===2)review();if(focus){if(step===1){(form.elements.namedItem('brief') as HTMLTextAreaElement).focus();}else{steps[step].tabIndex=-1;steps[step].focus();}}};
 document.querySelectorAll<HTMLAnchorElement>('[data-partnership-start]').forEach(link=>link.addEventListener('click',event=>{
  if(event.ctrlKey||event.metaKey||event.shiftKey||event.altKey)return;
  event.preventDefault();show(0,false);
  const service=form.elements.namedItem('service') as HTMLSelectElement;
  service.focus({preventScroll:true});
  service.scrollIntoView({block:'center',behavior:window.matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth'});
 }));
 const validateField=(field:HTMLInputElement|HTMLTextAreaElement|HTMLSelectElement,display=false)=>{
  field.setCustomValidity(field.disabled?'':partnershipFieldError(field.name,field.value));
  if(!field.disabled&&!field.validity.valid&&!field.validity.customError){
   const state=field.validity;
   const message=state.valueMissing?'Bu alanı doldurun.':
    state.typeMismatch?(field.name==='email'?'Geçerli bir e-posta adresi yazın.':'Geçerli bir web adresi yazın.'):
    state.tooShort?'En az '+field.getAttribute('minlength')+' karakter yazın.':
    state.tooLong?'En fazla '+field.getAttribute('maxlength')+' karakter yazın.':
    state.rangeUnderflow?(field.name==='date'?'Bugün veya sonrası bir tarih seçin.':'En az '+field.getAttribute('min')+' değerini girin.'):
    state.rangeOverflow?'En fazla '+field.getAttribute('max')+' değerini girin.':
    state.patternMismatch?'İstenen biçime uygun bir değer yazın.':
    state.stepMismatch?'Geçerli aralıkta bir değer girin.':'Geçerli bir değer girin.';
   field.setCustomValidity(message);
  }
  const valid=field.disabled||field.validity.valid;
  if(display){
   field.setAttribute('aria-invalid',String(!valid));
   const container=field.closest('.partnership-field');
   let error=container?.querySelector<HTMLElement>('.partnership-field-error');
   if(!valid&&container){
    if(!error){error=document.createElement('p');error.className='partnership-field-error';container.append(error);}
    error.id=field.id+'-error';error.hidden=false;error.textContent=field.validationMessage;
    const described=new Set((field.getAttribute('aria-describedby')||'').split(/\s+/).filter(Boolean));described.add(error.id);field.setAttribute('aria-describedby',[...described].join(' '));
   }else if(error)error.hidden=true;
  }
  return valid;
 };
 const validStep=()=>{for(const field of steps[step].querySelectorAll<HTMLInputElement|HTMLTextAreaElement|HTMLSelectElement>('input,textarea,select')){if(field.disabled)continue;if(!validateField(field,true)){field.reportValidity();return false;}}return true;};
 form.querySelectorAll<HTMLInputElement|HTMLTextAreaElement|HTMLSelectElement>('.partnership-field input,.partnership-field textarea,.partnership-field select').forEach(field=>{
  field.addEventListener('blur',()=>{
   if(field.name==='budget'&&field.value.trim()&&Number.isFinite(parsePartnershipBudget(field.value)))field.value=formatPartnershipBudget(field.value).replace(/ TL$/,'');
   validateField(field,true);
  });
  field.addEventListener('input',event=>{
   if(field.name==='budget'&&field instanceof HTMLInputElement&&!(event as InputEvent).isComposing){
    const raw=field.value,caret=field.selectionStart??raw.length;
    const significant=raw.slice(0,caret).replace(/[^\d,]/g,'').length;
    const formatted=formatPartnershipBudgetInput(raw);
    if(formatted!==raw){
     field.value=formatted;
     let position=0,count=0;
     while(position<formatted.length&&count<significant){if(/[\d,]/.test(formatted[position]))count++;position++;}
     field.setSelectionRange(position,position);
    }
   }
   field.setCustomValidity('');if(field.getAttribute('aria-invalid')==='true')validateField(field,true);
  });
 });

 next.addEventListener('click',()=>{if(validStep())show(step+1);});back.addEventListener('click',()=>show(step-1));form.querySelectorAll<HTMLElement>('[data-edit-step]').forEach(b=>b.addEventListener('click',()=>show(Number(b.dataset.editStep))));
 form.addEventListener('keydown',event=>{if(event.key==='Enter'&&!event.isComposing&&step<2&&event.target instanceof HTMLInputElement&&['text','url','email'].includes(event.target.type)){event.preventDefault();if(validStep())show(step+1);}});
 form.addEventListener('invalid',event=>{const field=event.target as HTMLInputElement;validateField(field,true);field.setAttribute('aria-invalid','true');const index=steps.findIndex(s=>s.contains(field));if(index>=0&&index!==step)show(index,false);},true);

 form.addEventListener('submit',event=>{if(step!==2){event.preventDefault();if(validStep())show(step+1);}});
 const invalid=form.querySelector<HTMLElement>('[aria-invalid=true]');const initial=invalid?steps.findIndex(s=>s.contains(invalid)):0;show(Math.max(0,initial),false);const error=document.querySelector<HTMLElement>('[data-partnership-error]');if(error)error.focus();
}
