import {albumId} from './album-identity.mjs';
import {buttonVariants} from './control-variants';
export function initEditorAlbums(visual:HTMLElement,onChange:()=>void){
 const tools=document.createElement('div');tools.className='editor-media-tools';tools.hidden=true;tools.setAttribute('role','group');tools.setAttribute('aria-label','Albüm bloğu');visual.before(tools);
 let selected:HTMLElement|null=null,refreshing=false,pending=false;
 const loaded=new WeakSet<HTMLElement>();
 const status=document.createElement('span');status.className='small muted';status.textContent='Bağlı albüm; değişiklikleri tüm kullanımlara yansır.';tools.append(status);
 function select(node:HTMLElement|null){selected?.classList.remove('editor-album-selected');selected=node;node?.classList.add('editor-album-selected');tools.hidden=!node;}
 function replace(html:string){if(!selected?.isConnected)return;const range=document.createRange();range.selectNode(selected);visual.focus();const selection=getSelection();selection?.removeAllRanges();selection?.addRange(range);document.execCommand('insertHTML',false,html);select(null);onChange();}
 function button(label:string,action:()=>void){const b=document.createElement('button');b.type='button';b.dataset.slot='button';b.className=buttonVariants({variant:'outline',size:'sm'});b.textContent=label;b.onclick=action;tools.append(b);return b;}
 button('Albümü değiştir',()=>{if(selected)document.dispatchEvent(new CustomEvent('arena-replace-album',{detail:selected}));});
 button('Albümü yönet',()=>{const id=albumId(selected?.className);if(id)window.open('/admin/medya/albumler/'+id,'_blank','noopener');});
 button('Yukarı taşı',()=>move(-1));button('Aşağı taşı',()=>move(1));button('Bloğu kaldır',()=>replace(''));
 function move(direction:number){
  if(!selected)return;const sibling=direction<0?selected.previousElementSibling:selected.nextElementSibling;if(!sibling)return;
  // Replace the adjacent pair in one native editing operation for undo/redo.
  const album=selected.outerHTML,other=sibling.outerHTML,range=document.createRange();range.setStartBefore(direction<0?sibling:selected);range.setEndAfter(direction<0?selected:sibling);
  visual.focus();const selection=getSelection();selection?.removeAllRanges();selection?.addRange(range);document.execCommand('insertHTML',false,direction<0?album+other:other+album);select(null);onChange();
 }
 async function refresh(force=false){
  if(refreshing){pending=true;return;}refreshing=true;
  try{
   const nodes=[...visual.querySelectorAll<HTMLElement>('.arena-album')];
   const ids=[...new Set(nodes.filter(n=>force||!loaded.has(n)).map(n=>albumId(n.className)).filter((id):id is string=>!!id))];
   for(const id of ids){
    try{
     const response=await fetch('/api/albums/'+id,{signal:AbortSignal.timeout(15000)});if(!response.ok)throw new Error('unavailable');const data=await response.json();
     for(const node of nodes.filter(n=>albumId(n.className)===id&&n.isConnected)){
      const template=document.createElement('template');template.innerHTML=data.html;const fresh=template.content.firstElementChild;
      if(!fresh){node.textContent='Albüm boş. Albümü yönetin veya bloğu kaldırın.';}else{node.replaceChildren(...fresh.childNodes);}
      node.contentEditable='false';loaded.add(node);node.removeAttribute('data-album-error');
     }
    }catch{for(const node of nodes.filter(n=>albumId(n.className)===id)){node.dataset.albumError='true';node.contentEditable='false';if(!node.querySelector('.album-editor-error')){const error=document.createElement('p');error.className='album-editor-error';error.textContent='Albüm önizlemesi yüklenemedi. Albüm silinmiş veya bağlantı kesilmiş olabilir; yeniden odaklanarak tekrar deneyebilirsin.';node.prepend(error);}}}
   }
   visual.querySelectorAll<HTMLElement>('.arena-album').forEach(n=>{n.contentEditable='false';if(!albumId(n.className)&&n.textContent!=='Geçersiz albüm referansı. Bloğu kaldırın.')n.textContent='Geçersiz albüm referansı. Bloğu kaldırın.';});
   if(selected&&!selected.isConnected)select(null);
  }finally{refreshing=false;if(pending){pending=false;void refresh();}}
 }
 visual.addEventListener('click',event=>{const node=(event.target as HTMLElement).closest<HTMLElement>('.arena-album');if(node){event.preventDefault();select(node);}else select(null);});
 const observer=new MutationObserver(()=>{if(!refreshing)void refresh();});observer.observe(visual,{childList:true,subtree:true});
 window.addEventListener('focus',()=>void refresh(true));window.addEventListener('pagehide',()=>observer.disconnect(),{once:true});window.addEventListener('pageshow',e=>{if(e.persisted){observer.observe(visual,{childList:true,subtree:true});void refresh(true);}});
 void refresh();
}
export function serializeEditorAlbums(copy:HTMLElement){
 copy.querySelectorAll<HTMLElement>('.arena-album').forEach(node=>{node.removeAttribute('contenteditable');node.removeAttribute('data-album-error');node.classList.remove('editor-album-selected');node.querySelectorAll('.album-editor-error').forEach(n=>n.remove());});
}
