import {initAlbumLightboxes,openAlbum} from './album-lightbox';
import {parseMediaUrl} from './editor-media.mjs';
type TweetWindow=Window & {twttr?:{widgets:{createTweet:(id:string,element:HTMLElement,options:object)=>Promise<HTMLElement|undefined>}}};
let twitter:Promise<void>|undefined;
export function loadTwitter(){
 if((window as TweetWindow).twttr?.widgets)return Promise.resolve();
 if(!twitter)twitter=new Promise<void>((resolve,reject)=>{
  const script=document.createElement('script');script.src='https://platform.twitter.com/widgets.js';script.async=true;
  const timer=setTimeout(()=>reject(new Error('timeout')),15000);
  script.onload=()=>{clearTimeout(timer);resolve();};script.onerror=()=>{clearTimeout(timer);reject(new Error('load'));};document.head.append(script);
 }).catch(error=>{twitter=undefined;throw error;});
 return twitter;
}
export function initArticleMedia(){
 initAlbumLightboxes();
 // Never hydrate editable HTML: runtime iframe/widgets must not enter saved content.
 document.querySelectorAll<HTMLElement>('.arena-embed[data-media-url]').forEach(figure=>{
  if(figure.closest('form,[contenteditable],#visual-editor')||figure.dataset.mediaReady)return;
  const media=parseMediaUrl(figure.dataset.mediaUrl);if(!media)return;
  figure.dataset.mediaReady='true';
  const slot=document.createElement('div');slot.className='arena-embed-player';figure.prepend(slot);
  if(media.src){
   const frame=document.createElement('iframe');frame.src=media.src;frame.title=media.provider==='youtube'?'YouTube videosu':'Vimeo videosu';frame.allow='fullscreen; picture-in-picture; encrypted-media';frame.allowFullscreen=true;frame.referrerPolicy='strict-origin-when-cross-origin';slot.append(frame);
  }else{
   void (async()=>{
    let timeout:ReturnType<typeof setTimeout>|undefined;
    try{
     await loadTwitter();if(!slot.isConnected)return;
     const result=await Promise.race([(window as TweetWindow).twttr?.widgets.createTweet(media.id,slot,{dnt:true,lang:'tr',align:'center'}),new Promise<never>((_,reject)=>{timeout=setTimeout(()=>reject(new Error('timeout')),15000);})]);
     if(!result)throw new Error('unavailable');
    }catch{slot.remove();}finally{clearTimeout(timeout);}
   })();
  }
 });
 document.querySelectorAll<HTMLImageElement>('.arena-gallery img').forEach(image=>{
  if(image.closest('form,[contenteditable],#visual-editor,.arena-album')||image.dataset.galleryReady)return;
  image.dataset.galleryReady='true';image.tabIndex=0;image.setAttribute('role','button');image.setAttribute('aria-label',(image.alt||'Görsel')+' · Büyüt');
  const open=()=>{
   const gallery=image.closest('.arena-gallery')!;
   const images=[...gallery.querySelectorAll<HTMLImageElement>('img')].filter(item=>!item.closest('form,[contenteditable],#visual-editor,.arena-album'));
   const photos=images.map(item=>({url:item.currentSrc||item.src,alt:item.alt,caption:item.closest('figure')?.querySelector('figcaption')?.textContent?.trim()||''}));
   openAlbum(photos,images.indexOf(image),image);
  };
  image.addEventListener('click',open);image.addEventListener('keydown',event=>{if(event.key==='Enter'||event.key===' '){event.preventDefault();open();}});
 });
}
