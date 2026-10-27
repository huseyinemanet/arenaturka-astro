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
  const move=(left:number,releaseVelocity?:number)=>{
   cancelAnimationFrame(frame);
   track.dataset.animating='true';
   const from=track.scrollLeft,to=Math.max(0,Math.min(track.scrollWidth-track.clientWidth,left));
   if(reduce.matches){track.scrollLeft=to;delete track.dataset.animating;update();return;}
   // Continue the release velocity, then let one damped spring settle the whole row.
   let position=from,velocity=releaseVelocity??(to-from)*1.4;
   const start=performance.now();let previous=start;
   const tick=(now:number)=>{
    let elapsed=Math.min((now-previous)/1000,.04);previous=now;
    while(elapsed>0){
     const dt=Math.min(elapsed,1/120);
     velocity+=((to-position)*160-velocity*20)*dt;
     position+=velocity*dt;elapsed-=dt;
    }
    // Limit the landing overshoot to six pixels even on a long desktop jump.
    track.scrollLeft=Math.max(Math.min(from,to)-6,Math.min(Math.max(from,to)+6,position));
    if((Math.abs(to-position)>.25||Math.abs(velocity)>4)&&now-start<1400)frame=requestAnimationFrame(tick);
    else {track.scrollLeft=to;delete track.dataset.animating;update();}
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
   drag.velocity=drag.velocity*.35+(event.clientX-drag.lastX)/Math.max(1,now-drag.time)*.65;drag.lastX=event.clientX;drag.time=now;
   track.scrollLeft=drag.left-dx;
  };
  const up=(event:PointerEvent)=>{
   if(!drag||event.pointerId!==drag.id)return;
   const state=drag;drag=null;
   if(track.hasPointerCapture(event.pointerId))track.releasePointerCapture(event.pointerId);
   if(!state.moved){delete track.dataset.dragging;return;}
   suppressClick=true;
   const velocity=performance.now()-state.time<100?state.velocity:0;
   const projected=track.scrollLeft-velocity*480;
   const target=positions().reduce((best,left)=>Math.abs(left-projected)<Math.abs(best-projected)?left:best,0);
   move(target,-velocity*1000);delete track.dataset.dragging;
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
