export function initRelatedCarousels(){
 document.querySelectorAll<HTMLElement>('[data-related-carousel]').forEach(section=>{
  if(section.dataset.carouselReady)return;
  const track=section.querySelector<HTMLElement>('[data-related-track]'),dots=section.querySelector<HTMLElement>('[data-related-dots]');
  if(!track||!dots)return;
  section.dataset.carouselReady='true';
  const items=Array.from(track.children) as HTMLElement[];
  const reduce=matchMedia('(prefers-reduced-motion: reduce)');
  let perPage=3,buttons:HTMLButtonElement[]=[],frame=0;
  const position=(page:number)=>Math.min(Math.max(0,track.scrollWidth-track.clientWidth),(items[page*perPage]?.offsetLeft||0)-(items[0]?.offsetLeft||0));
  const update=()=>{
   frame=0;let nearest=0;
   buttons.forEach((_,page)=>{if(Math.abs(track.scrollLeft-position(page))<Math.abs(track.scrollLeft-position(nearest)))nearest=page;});
   buttons.forEach((button,page)=>{if(page===nearest)button.setAttribute('aria-current','true');else button.removeAttribute('aria-current');});
  };
  const resize=()=>{
   perPage=matchMedia('(max-width: 809.98px)').matches?1:3;
   const pages=Math.ceil(items.length/perPage);
   if(buttons.length!==pages){
    buttons=Array.from({length:pages},(_,page)=>{
     const button=document.createElement('button');button.type='button';button.setAttribute('aria-label',`${page+1}. haber grubunu göster`);
     button.onclick=()=>track.scrollTo({left:position(page),behavior:reduce.matches?'instant':'smooth'});return button;
    });
    dots.replaceChildren(...buttons);
   }
   dots.hidden=pages<2;update();
  };
  const scroll=()=>{if(!frame)frame=requestAnimationFrame(update);};
  const observer=new ResizeObserver(resize);observer.observe(track);
  track.addEventListener('scroll',scroll,{passive:true});resize();
  window.addEventListener('pagehide',()=>{observer.disconnect();track.removeEventListener('scroll',scroll);cancelAnimationFrame(frame);},{once:true});
 });
}
