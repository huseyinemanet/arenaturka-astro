import * as React from 'react';
import {Carousel, CarouselContent, CarouselNext, CarouselPrevious, type CarouselApi} from './ui/carousel';

// Astro supplies the original server-rendered PostCards as a static slot.
// An explicit container lets Embla use those slides without changing their markup.
export default function RelatedCarousel({children,columns=3,step='auto',loop=false,duration=25,arrows=true,dots=true,label='Önerilen haberler',navLabel='Önerilen haber grupları',dotLabels}:{children:React.ReactNode;columns?:number;step?:1|'auto';loop?:boolean;duration?:number;arrows?:boolean;dots?:boolean;label?:string;navLabel?:string;dotLabels?:string[]}) {
 const [api,setApi]=React.useState<CarouselApi>();
 const [selected,setSelected]=React.useState(0);
 const [count,setCount]=React.useState(0);
 const [reduced,setReduced]=React.useState(true);
 React.useEffect(()=>{
  const media=matchMedia('(prefers-reduced-motion: reduce)');
  const update=()=>setReduced(media.matches);update();
  media.addEventListener('change',update);return()=>media.removeEventListener('change',update);
 },[]);
 React.useEffect(()=>{
  if(!api)return;
  const update=()=>{setSelected(api.selectedScrollSnap());setCount(api.scrollSnapList().length);};
  update();api.on('select',update);api.on('reInit',update);
  return()=>{api.off('select',update);api.off('reInit',update);};
 },[api]);
 return <Carousel className="article-shadcn-carousel" aria-label={label} tabIndex={0} setApi={setApi}
  style={{'--related-columns':columns} as React.CSSProperties}
  data-ready={api?'true':undefined}
  opts={{align:'start',slidesToScroll:step,loop,container:'[data-related-track]',slides:'[data-slot="carousel-item"]',duration:reduced?0:duration}}>
  <CarouselContent className="block m-0 article-carousel-slot">{children}</CarouselContent>
  <nav className="article-carousel-controls" aria-label={navLabel} hidden={count<2||(!arrows&&!dots)}>
   {arrows&&<CarouselPrevious className="static m-0 translate-x-0 translate-y-0 article-carousel-arrow" />}
   {dots&&<div className="article-carousel-dots">{Array.from({length:count},(_,i)=><button key={i} type="button" aria-label={dotLabels?.[i]?`${dotLabels[i]} haberlerini göster`:`${i+1}. haber grubunu göster`} aria-current={selected===i?'true':undefined} onClick={()=>api?.scrollTo(i,reduced)}/>)}</div>}
   {arrows&&<CarouselNext className="static m-0 translate-x-0 translate-y-0 article-carousel-arrow" />}
  </nav>
 </Carousel>;
}
