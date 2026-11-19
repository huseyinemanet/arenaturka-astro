import {useEffect,useState,useId} from 'react';
import {createRoot} from 'react-dom/client';
import {Tooltip,TooltipContent,TooltipProvider} from '../components/ui/tooltip';
function EditorTooltip({button}:{button:HTMLElement}){
 const [open,setOpen]=useState(false),id=useId();
 const [label]=useState(()=>button.title||button.getAttribute('aria-label')||'');
 useEffect(()=>{
  button.removeAttribute('title');
  const show=()=>{if(!button.matches(':disabled'))setOpen(true);},hide=()=>setOpen(false);
  const key=(event:KeyboardEvent)=>{if(event.key==='Escape')hide();};
  button.addEventListener('pointerenter',show);button.addEventListener('pointerleave',hide);
  button.addEventListener('focus',show);button.addEventListener('blur',hide);button.addEventListener('click',hide);
  document.addEventListener('keydown',key);
  return ()=>{button.removeEventListener('pointerenter',show);button.removeEventListener('pointerleave',hide);button.removeEventListener('focus',show);button.removeEventListener('blur',hide);button.removeEventListener('click',hide);document.removeEventListener('keydown',key);};
 },[button]);
 useEffect(()=>{if(open)button.setAttribute('aria-describedby',id);else button.removeAttribute('aria-describedby');return ()=>button.removeAttribute('aria-describedby');},[button,id,open]);
 return <Tooltip open={open} onOpenChange={setOpen}><TooltipContent id={id} anchor={button}>{label}</TooltipContent></Tooltip>;
}
export function initEditorTooltips(toolbar:HTMLElement,selector='button',{observeRows=false}={}){
 const mount=document.createElement('span');
 mount.hidden=true;
 toolbar.after(mount);
 const root=createRoot(mount);
 const keys=new WeakMap<HTMLElement,number>();
 let nextKey=0;
 function render(){
  const buttons=Array.from(toolbar.querySelectorAll<HTMLElement>(selector));
  root.render(<TooltipProvider>{buttons.map(button=>{
   if(!keys.has(button))keys.set(button,nextKey++);
   return <EditorTooltip key={keys.get(button)} button={button}/>;
  })}</TooltipProvider>);
 }
 render();
 if(observeRows)new MutationObserver(render).observe(toolbar,{childList:true,subtree:true});
}
