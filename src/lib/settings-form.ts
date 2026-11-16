import {initUnsavedNavigation} from './unsaved-navigation';
import {notifyAdmin} from './admin-toast';
export function initSettingsForm(){
 const form=document.querySelector<HTMLFormElement>('#site-settings-form');if(!form)return;
 const fields=[...form.querySelectorAll<HTMLInputElement|HTMLSelectElement|HTMLTextAreaElement>('[data-saved]')],feedback=form.querySelector<HTMLElement>('#settings-feedback')!;
 const tabs=document.querySelector<HTMLElement>('.settings-tabs'),activeTab=tabs?.querySelector<HTMLElement>('[aria-current=page]');
 const revealActiveTab=()=>{if(!tabs||!activeTab)return;const parent=tabs.getBoundingClientRect(),active=activeTab.getBoundingClientRect();if(active.right>parent.right)tabs.scrollLeft+=active.right-parent.right;else if(active.left<parent.left)tabs.scrollLeft-=parent.left-active.left;};
 revealActiveTab();window.addEventListener('resize',revealActiveTab);
 let leaving=false;
 const current=(field:HTMLInputElement|HTMLSelectElement|HTMLTextAreaElement)=>(field as HTMLInputElement).type==='checkbox'?((field as HTMLInputElement).checked?'1':'0'):field.value;
 const dirty=()=>fields.some(field=>current(field)!==field.dataset.saved);
 const sync=()=>{leaving=false;feedback.textContent=dirty()?'Kaydedilmemiş değişiklikler var.':'Değişiklik yok.';};
 form.addEventListener('input',sync);form.addEventListener('change',sync);
 form.addEventListener('reset',event=>{event.preventDefault();const wasDirty=dirty();for(const field of fields){if((field as HTMLInputElement).type==='checkbox')(field as HTMLInputElement).checked=field.dataset.saved==='1';else field.value=field.dataset.saved||'';field.removeAttribute('aria-invalid');}document.querySelector('#settings-error-summary')?.remove();form.querySelectorAll('.settings-field-error,[data-admin-field-error]').forEach(e=>e.remove());sync();feedback.textContent='Değişiklikler geri alındı.';if(wasDirty)notifyAdmin('Kaydedilmemiş değişiklikler geri alındı.');});
 form.addEventListener('admin:result',event=>{const result=(event as CustomEvent).detail;leaving=!!result.ok&&!!result.location;});
 window.addEventListener('pageshow',()=>{leaving=false;});
 initUnsavedNavigation({isDirty:dirty,isLeaving:()=>leaving});
 sync();document.querySelector<HTMLElement>('#settings-error-summary')?.focus();
 // Old links to the previous single-page form keep their destination section.
 const oldSection=({'#settings-lists':'okuma','#settings-comments':'tartisma'} as Record<string,string>)[location.hash];
 if(oldSection&&!dirty()&&location.pathname==='/admin/ayarlar')location.replace('/admin/ayarlar/'+oldSection);
}
