type Photo={url:string;alt:string;caption:string};
export function initAlbumLightboxes(){
 document.querySelectorAll<HTMLElement>('.arena-album').forEach(album=>{
  if(album.closest('form,[contenteditable],#visual-editor,#media-picker')||album.dataset.albumReady)return;
  const template=album.querySelector<HTMLTemplateElement>('template.arena-album-data');if(!template)return;
  let photos:Photo[];try{photos=JSON.parse(template.content.textContent||'[]');}catch{return;}if(!photos.length)return;
  album.dataset.albumReady='true';
  album.querySelectorAll<HTMLAnchorElement>('[data-album-index]').forEach(link=>link.addEventListener('click',event=>{if(event.metaKey||event.ctrlKey||event.shiftKey||event.altKey)return;event.preventDefault();openAlbum(photos,Number(link.dataset.albumIndex)||0,link);}));
 });
}
function openAlbum(photos:Photo[],initial:number,trigger:HTMLElement){
 const dialog=document.createElement('dialog');dialog.className='arena-album-lightbox';dialog.setAttribute('aria-label','Fotoğraf albümü');
 const top=document.createElement('div');top.className='arena-album-lightbox-top';
 const counter=document.createElement('span');counter.setAttribute('aria-live','polite');counter.setAttribute('aria-atomic','true');
 function button(label:string,cls:string,action:()=>void){const b=document.createElement('button');b.type='button';b.textContent=label;b.className=cls;b.onclick=action;return b;}
 let closing=false;const reduce=matchMedia('(prefers-reduced-motion: reduce)').matches;
 function close(){if(closing)return;closing=true;dialog.classList.add('is-closing');setTimeout(()=>dialog.close(),reduce?0:180);}
 const closeButton=button('Kapat','arena-album-close',close);top.append(counter,closeButton);
 const stage=document.createElement('div');stage.className='arena-album-stage';
 const image=document.createElement('img');image.draggable=false;image.setAttribute('data-no-skeleton','');
 const status=document.createElement('p');status.setAttribute('role','status');status.className='arena-album-load-status';
 const caption=document.createElement('p');caption.className='arena-album-caption';
 const retry=button('Yeniden dene','arena-album-retry',()=>show(index,0,true));retry.hidden=true;
 let index=initial,generation=0;
 const prev=button('Önceki','arena-album-prev',()=>show(index-1,-1)),next=button('Sonraki','arena-album-next',()=>show(index+1,1));prev.hidden=next.hidden=photos.length<2;
 stage.append(image,status,retry);dialog.append(top,prev,stage,next,caption);document.body.append(dialog);
 const overflow=document.documentElement.style.overflow;document.documentElement.style.overflow='hidden';
 const preloads=new Map<number,HTMLImageElement>();
 function show(position:number,direction=0,reload=false){
  index=(position+photos.length)%photos.length;const photo=photos[index],current=++generation;
  counter.textContent=`${index+1} / ${photos.length}`;caption.textContent=photo.caption||'';caption.hidden=!photo.caption;status.textContent='Fotoğraf yükleniyor…';retry.hidden=true;image.hidden=true;
  image.onload=()=>{if(current!==generation)return;status.textContent='';image.hidden=false;if(!reduce)image.animate([{opacity:0,transform:`translateX(${direction*32}px)`},{opacity:1,transform:'translateX(0)'}],{duration:180,easing:'ease-out'});};
  image.onerror=()=>{if(current!==generation)return;status.textContent='Fotoğraf yüklenemedi.';retry.hidden=false;};
  image.alt=photo.alt||'';if(reload)image.removeAttribute('src');image.src=photo.url;
  const wanted=new Set([(index+photos.length-1)%photos.length,(index+1)%photos.length]);
  for(const key of preloads.keys())if(!wanted.has(key))preloads.delete(key);
  if(photos.length>1)for(const key of wanted)if(!preloads.has(key)){const preload=new Image();preload.src=photos[key].url;preloads.set(key,preload);}
 }
 dialog.addEventListener('keydown',e=>{
  if(e.key==='Tab'){const controls=[...dialog.querySelectorAll<HTMLButtonElement>('button')].filter(b=>!b.hidden&&!b.disabled&&b.getClientRects().length>0),first=controls[0],last=controls.at(-1);if(e.shiftKey&&(document.activeElement===first||!dialog.contains(document.activeElement))){e.preventDefault();last?.focus();}else if(!e.shiftKey&&(document.activeElement===last||!dialog.contains(document.activeElement))){e.preventDefault();first?.focus();}}
  if(e.key==='ArrowLeft'){e.preventDefault();show(index-1,-1);}if(e.key==='ArrowRight'){e.preventDefault();show(index+1,1);}});
 dialog.addEventListener('cancel',e=>{e.preventDefault();close();});dialog.addEventListener('click',e=>{if(e.target===dialog||e.target===stage)close();});
 let start:{x:number;y:number}|null=null;
 stage.addEventListener('touchstart',e=>{if(e.touches.length===1)start={x:e.touches[0].clientX,y:e.touches[0].clientY};else start=null;},{passive:true});
 stage.addEventListener('touchend',e=>{if(!start)return;const dx=e.changedTouches[0].clientX-start.x,dy=e.changedTouches[0].clientY-start.y;start=null;if(dy>100&&Math.abs(dy)>Math.abs(dx)*1.3)close();else if(Math.abs(dx)>55&&Math.abs(dx)>Math.abs(dy)*1.3&&photos.length>1)show(index+(dx<0?1:-1),dx<0?1:-1);},{passive:true});
 dialog.addEventListener('close',()=>{generation++;preloads.clear();dialog.remove();document.documentElement.style.overflow=overflow;if(trigger.isConnected)trigger.focus();},{once:true});
 const pagehide=()=>dialog.close();window.addEventListener('pagehide',pagehide,{once:true});dialog.addEventListener('close',()=>window.removeEventListener('pagehide',pagehide),{once:true});dialog.showModal();show(initial);closeButton.focus();
}
