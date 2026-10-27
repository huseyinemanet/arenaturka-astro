export function initRelatedCarousels(){
 document.querySelectorAll<HTMLElement>('[data-related-carousel]').forEach(section=>{
  if(section.dataset.carouselReady)return;
  const track=section.querySelector<HTMLElement>('[data-related-track]'),dots=section.querySelector<HTMLElement>('[data-related-dots]');
  if(!track||!dots)return;
  section.dataset.carouselReady='true';
  const items=Array.from(track.children) as HTMLElement[];
  const reduce=matchMedia('(prefers-reduced-motion: reduce)');
  let perPage=3,buttons:HTMLButtonElement[]=[],frame=0;
  let drag:{id:number;x:number;left:number;lastX:number;time:number;velocity:number;moved:boolean}|null=null;
  let suppressClick=false;
  const positions=()=>buttons.map((_,index)=>Math.min(items[index*perPage]?.offsetLeft-items[0].offsetLeft||0,track.scrollWidth-track.clientWidth));
  const current=()=>positions().reduce((best,left,index,all)=>Math.abs(left-track.scrollLeft)<Math.abs(all[best]-track.scrollLeft)?index:best,0);
  const update=()=>{buttons.forEach((button,index)=>{if(index===current())button.setAttribute('aria-current','true');else button.removeAttribute('aria-current');});};
  const move=(left:number)=>{
   cancelAnimationFrame(frame);
   track.dataset.animating='true';
   const from=track.scrollLeft,to=Math.max(0,Math.min(track.scrollWidth-track.clientWidth,left)),start=performance.now();
   if(reduce.matches){track.scrollLeft=to;delete track.dataset.animating;update();return;}
   const tick=(now:number)=>{
    const progress=Math.min(1,(now-start)/560);
    const t=progress-1;
    const eased=1+1.4*t*t*t+.4*t*t;
    track.scrollLeft=from+(to-from)*eased;
    if(progress<1)frame=requestAnimationFrame(tick);else {
     delete track.dataset.animating;update();
    }
   };
   frame=requestAnimationFrame(tick);
  };
  const resize=()=>{
   const previous=current()*perPage;
   perPage=matchMedia('(max-width: 809.98px)').matches?1:3;
   const pages=Math.ceil(items.length/perPage);
   if(buttons.length!==pages){
    buttons=Array.from({length:pages},(_,index)=>{
     const button=document.createElement('button');button.type='button';button.setAttribute('aria-label',`${index+1}. haber grubunu göster`);
     button.onclick=()=>move(positions()[index]);return button;
    });
    dots.replaceChildren(...buttons);
   }
   dots.hidden=pages<2;
   cancelAnimationFrame(frame);delete track.dataset.animating;track.scrollLeft=positions()[Math.min(pages-1,Math.floor(previous/perPage))]||0;update();
  };
  const down=(event:PointerEvent)=>{
   if(event.pointerType!=='mouse'||event.button!==0)return;
   cancelAnimationFrame(frame);delete track.dataset.animating;suppressClick=false;
   drag={id:event.pointerId,x:event.clientX,left:track.scrollLeft,lastX:event.clientX,time:performance.now(),velocity:0,moved:false};
  };
  const pointerMove=(event:PointerEvent)=>{
   if(!drag||event.pointerId!==drag.id)return;
   const now=performance.now(),dx=event.clientX-drag.x;
   if(!drag.moved&&Math.abs(dx)>5){drag.moved=true;track.setPointerCapture(event.pointerId);track.dataset.dragging='true';}
   if(!drag.moved)return;
   event.preventDefault();
   drag.velocity=(event.clientX-drag.lastX)/Math.max(1,now-drag.time);drag.lastX=event.clientX;drag.time=now;
   track.scrollLeft=drag.left-dx;
  };
  const up=(event:PointerEvent)=>{
   if(!drag||event.pointerId!==drag.id)return;
   const state=drag;drag=null;delete track.dataset.dragging;
   if(track.hasPointerCapture(event.pointerId))track.releasePointerCapture(event.pointerId);
   if(!state.moved)return;
   suppressClick=true;
   const velocity=performance.now()-state.time<100?state.velocity:0;
   const projected=track.scrollLeft-velocity*240;
   const target=positions().reduce((best,left)=>Math.abs(left-projected)<Math.abs(best-projected)?left:best,0);
   move(target);
  };
  const click=(event:MouseEvent)=>{if(suppressClick){event.preventDefault();event.stopPropagation();suppressClick=false;}};
  const interrupt=()=>{cancelAnimationFrame(frame);delete track.dataset.animating;};
  const key=(event:KeyboardEvent)=>{if(event.key==='ArrowLeft'||event.key==='ArrowRight'){event.preventDefault();move(positions()[Math.max(0,Math.min(buttons.length-1,current()+(event.key==='ArrowRight'?1:-1)))]);}};
  const preventDrag=(event:DragEvent)=>event.preventDefault();
  track.tabIndex=0;track.setAttribute('aria-label','Önerilen haberler');
  const observer=new ResizeObserver(resize);observer.observe(track);
  track.addEventListener('scroll',update,{passive:true});track.addEventListener('pointerdown',down);track.addEventListener('pointermove',pointerMove);
  track.addEventListener('pointerup',up);track.addEventListener('pointercancel',up);track.addEventListener('click',click,true);
  track.addEventListener('wheel',interrupt,{passive:true});track.addEventListener('touchstart',interrupt,{passive:true});track.addEventListener('keydown',key);track.addEventListener('dragstart',preventDrag);resize();
  window.addEventListener('pagehide',()=>{
   observer.disconnect();cancelAnimationFrame(frame);
   track.removeEventListener('scroll',update);track.removeEventListener('pointerdown',down);track.removeEventListener('pointermove',pointerMove);track.removeEventListener('pointerup',up);track.removeEventListener('pointercancel',up);track.removeEventListener('click',click,true);track.removeEventListener('wheel',interrupt);track.removeEventListener('touchstart',interrupt);track.removeEventListener('keydown',key);track.removeEventListener('dragstart',preventDrag);
  },{once:true});
 });
}
