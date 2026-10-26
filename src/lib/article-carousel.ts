export function initRelatedCarousels(){
 document.querySelectorAll<HTMLElement>('[data-related-carousel]').forEach(section=>{
  if(section.dataset.carouselReady)return;
  const track=section.querySelector<HTMLElement>('[data-related-track]'),dots=section.querySelector<HTMLElement>('[data-related-dots]');
  if(!track||!dots)return;
  section.dataset.carouselReady='true';
  const items=Array.from(track.children) as HTMLElement[];
  const reduce=matchMedia('(prefers-reduced-motion: reduce)');
  let perPage=3,page=0,buttons:HTMLButtonElement[]=[],touch:{x:number;y:number}|null=null;
  const show=(next:number,animate=true)=>{
   page=Math.max(0,Math.min(buttons.length-1,next));
   items.forEach((item,index)=>{
    item.getAnimations().forEach(animation=>animation.cancel());
    item.hidden=index<page*perPage||index>=(page+1)*perPage;
    if(!item.hidden&&animate&&!reduce.matches)item.animate([{opacity:0},{opacity:1}],{duration:220,easing:'ease-out'});
   });
   buttons.forEach((button,index)=>{if(index===page)button.setAttribute('aria-current','true');else button.removeAttribute('aria-current');});
  };
  const resize=()=>{
   const nextPerPage=matchMedia('(max-width: 809.98px)').matches?1:3;
   const nextPage=Math.floor(page*perPage/nextPerPage);perPage=nextPerPage;
   const pages=Math.ceil(items.length/perPage);
   if(buttons.length!==pages){
    buttons=Array.from({length:pages},(_,index)=>{
     const button=document.createElement('button');button.type='button';button.setAttribute('aria-label',`${index+1}. haber grubunu göster`);
     button.onclick=()=>show(index);return button;
    });
    dots.replaceChildren(...buttons);
   }
   dots.hidden=pages<2;show(nextPage,false);
  };
  const start=(event:TouchEvent)=>{touch=event.touches.length===1?{x:event.touches[0].clientX,y:event.touches[0].clientY}:null;};
  const end=(event:TouchEvent)=>{
   if(!touch||!event.changedTouches.length)return;
   const dx=event.changedTouches[0].clientX-touch.x,dy=event.changedTouches[0].clientY-touch.y;touch=null;
   if(Math.abs(dx)>55&&Math.abs(dx)>Math.abs(dy)*1.3)show(page+(dx<0?1:-1));
  };
  const observer=new ResizeObserver(resize);observer.observe(track);
  track.addEventListener('touchstart',start,{passive:true});track.addEventListener('touchend',end,{passive:true});resize();
  window.addEventListener('pagehide',()=>{observer.disconnect();track.removeEventListener('touchstart',start);track.removeEventListener('touchend',end);},{once:true});
 });
}
