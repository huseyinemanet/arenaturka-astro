import {parseMediaUrl,mediaEmbedHtml} from './editor-media.mjs';
import {loadTwitter} from './article-media';
import {buttonVariants} from './control-variants';

// Persist only the canonical media reference, never provider-generated DOM.
export function serializeEditorEmbeds(copy:HTMLElement){
 copy.querySelectorAll<HTMLElement>('.arena-embed[data-media-url]').forEach(figure=>{
  const html=mediaEmbedHtml(figure.dataset.mediaUrl);
  if(html)figure.outerHTML=html;
 });
}
export function initEditorPreviews(visual:HTMLElement){
 const mounted=new WeakMap<HTMLElement,string>();
 function hydrate(){
  visual.querySelectorAll<HTMLElement>('.arena-embed[data-media-url]').forEach(figure=>{
   const media=parseMediaUrl(figure.dataset.mediaUrl);if(!media||mounted.get(figure)===media.href)return;
   mounted.set(figure,media.href);figure.contentEditable='false';
   figure.querySelectorAll('[data-editor-preview]').forEach(node=>node.remove());
   const slot=document.createElement('div');slot.className='arena-embed-player editor-embed-preview';slot.dataset.editorPreview='true';figure.prepend(slot);
   if(media.src){
    const frame=document.createElement('iframe');frame.src=media.src;frame.title=media.provider==='youtube'?'YouTube videosu':'Vimeo videosu';frame.allow='fullscreen; picture-in-picture; encrypted-media';frame.allowFullscreen=true;frame.referrerPolicy='strict-origin-when-cross-origin';slot.append(frame);
   }else{
    const load=async()=>{
     slot.replaceChildren();const status=document.createElement('p');status.textContent='X paylaşımı yükleniyor…';status.setAttribute('role','status');slot.append(status);
     const target=document.createElement('div');slot.append(target);let timeout:ReturnType<typeof setTimeout>|undefined;
     try{
      await loadTwitter();if(!slot.isConnected)return;
      const widgets=(window as Window & {twttr?:{widgets:{createTweet:(id:string,node:HTMLElement,options:object)=>Promise<HTMLElement|undefined>}}}).twttr?.widgets;
      const result=await Promise.race([widgets?.createTweet(media.id,target,{dnt:true,lang:'tr',align:'center'}),new Promise<never>((_,reject)=>{timeout=setTimeout(()=>reject(new Error('timeout')),15000);})]);
      if(!result)throw new Error('unavailable');status.remove();
     }catch{
      target.remove();status.textContent='X önizlemesi yüklenemedi. Paylaşım silinmiş veya erişim engellenmiş olabilir; aşağıdaki kaynak bağlantısını açabilirsin.';
      const retry=document.createElement('button');retry.type='button';retry.dataset.slot='button';retry.className=buttonVariants({variant:'outline',size:'sm'});retry.textContent='Yeniden dene';retry.onclick=()=>void load();slot.append(retry);
     }finally{clearTimeout(timeout);}
    };void load();
   }
  });
 }
 const observer=new MutationObserver(records=>{
  if(records.some(record=>record.type==='attributes'||[...record.addedNodes].some(node=>node instanceof HTMLElement&&(node.matches('.arena-embed')||node.querySelector('.arena-embed')))))hydrate();
 });
 observer.observe(visual,{childList:true,subtree:true,attributes:true,attributeFilter:['data-media-url']});hydrate();
 window.addEventListener('pagehide',()=>observer.disconnect(),{once:true});
 window.addEventListener('pageshow',event=>{if(event.persisted){observer.observe(visual,{childList:true,subtree:true,attributes:true,attributeFilter:['data-media-url']});hydrate();}});
}
