import {initMediaPicker} from './media-picker';

export function initSiteImages(){
 const form=document.querySelector<HTMLFormElement>('#site-settings-form');
 if(!form)return;
 const picker=initMediaPicker();
 if(!picker)return;
 const controls=[...form.querySelectorAll<HTMLElement>('[data-site-image]')];
 const field=(control:HTMLElement)=>control.querySelector<HTMLInputElement>('input[data-saved]')!;
 const preview=(control:HTMLElement)=>{
  control.querySelector<HTMLImageElement>('[data-site-image-value]')!.src=field(control).value||control.dataset.default!;
 };
 const choose=(control:HTMLElement,url:string)=>{
  field(control).value=url;
  field(control).dispatchEvent(new Event('change',{bubbles:true}));
  preview(control);
 };
 for(const control of controls){
  const open=(file?:File)=>picker.openAsset({
   onSelect:item=>choose(control,item.url),
   onReset:()=>choose(control,''),
   canReset:!!field(control).value,
   file,
  });
  control.querySelector('[data-image-library]')!.addEventListener('click',()=>open());
  const drop=control.querySelector<HTMLElement>('[data-image-drop]');
  drop?.addEventListener('click',()=>open());
  drop?.addEventListener('keydown',event=>{
   if(event.key==='Enter'||event.key===' '){event.preventDefault();open();}
  });
  drop?.addEventListener('dragover',event=>{event.preventDefault();drop.dataset.dragging='true';});
  drop?.addEventListener('dragleave',()=>delete drop.dataset.dragging);
  drop?.addEventListener('drop',event=>{
   event.preventDefault();delete drop.dataset.dragging;
   const file=event.dataTransfer?.files[0];if(file)open(file);
  });
 }
 form.addEventListener('reset',()=>queueMicrotask(()=>controls.forEach(preview)));
}
