import {mediaEmbedHtml,parseMediaUrl,mediaGalleryHtml} from './editor-media.mjs';
export function initEditorMedia({visual,source,getMode,onChange}:{visual:HTMLElement;source:HTMLTextAreaElement;getMode:()=>string;onChange:()=>void}){
 let selected:HTMLElement|null=null;
 const tools=document.createElement('div');tools.className='editor-media-tools';
 const add=document.createElement('button');add.type='button';add.className='button secondary';add.textContent='Video / X ekle';
 const gallery=document.createElement('button');gallery.type='button';gallery.className='button secondary';gallery.textContent='Galeri ekle';gallery.dataset.mediaTarget='gallery';
 const edit=document.createElement('button');edit.type='button';edit.className='button secondary';edit.textContent='Medya bloğunu düzenle';edit.disabled=true;
 tools.append(add,gallery,edit);visual.parentElement!.insertBefore(tools,visual);
 let range:Range|null=null;
 document.addEventListener('selectionchange',()=>{const s=getSelection();if(s?.rangeCount&&visual.contains(s.anchorNode)&&visual.contains(s.focusNode))range=s.getRangeAt(0).cloneRange();});
 function insert(html:string){
  if(getMode()==='source'){source.setRangeText(html,source.selectionStart,source.selectionEnd,'end');source.dispatchEvent(new Event('input',{bubbles:true}));}
  else{
   const insertion=range&&visual.contains(range.commonAncestorContainer)?range.cloneRange():document.createRange();
   if(!range||!visual.contains(insertion.commonAncestorContainer)){insertion.selectNodeContents(visual);insertion.collapse(false);}
   let top:Node|null=insertion.startContainer===visual?null:insertion.startContainer;
   while(top&&top.parentNode!==visual)top=top.parentNode;
   if(top){insertion.setStartAfter(top);insertion.collapse(true);if(top instanceof HTMLElement&&!top.textContent?.trim()&&!top.querySelector('img,figure,iframe'))top.remove();}
   const template=document.createElement('template');template.innerHTML=html+'<p><br></p>';const tail=template.content.lastChild!;insertion.insertNode(template.content);
   const caret=document.createRange();caret.selectNodeContents(tail);caret.collapse(true);visual.focus();const selection=getSelection();selection?.removeAllRanges();selection?.addRange(caret);range=caret.cloneRange();
  }
  onChange();
 }
 function select(node:HTMLElement|null){selected?.classList.remove('editor-media-selection');selected=node;selected?.classList.add('editor-media-selection');edit.disabled=!node;}
 visual.addEventListener('click',event=>{const target=event.target as HTMLElement;const block=target.closest<HTMLElement>('.arena-gallery,.arena-embed');select(block&&visual.contains(block)?block:null);if(block?.classList.contains('arena-embed'))event.preventDefault();});
 function dialog(title:string){
  const box=document.createElement('dialog');box.className='editor-media-dialog ui-native-dialog';box.setAttribute('aria-label',title);const heading=document.createElement('h2');heading.textContent=title;box.append(heading);document.body.append(box);
  box.addEventListener('close',()=>{box.remove();visual.focus();},{once:true});return box;
 }
 function button(label:string,action:()=>void){const b=document.createElement('button');b.type='button';b.className='button secondary';b.textContent=label;b.onclick=action;return b;}
 function embedDialog(node:HTMLElement|null=null){
  const box=dialog('Video veya X paylaşımı');const label=document.createElement('label');label.textContent='YouTube, Vimeo veya X bağlantısı';const input=document.createElement('input');input.type='url';input.className='input';input.value=node?.dataset.mediaUrl||'';label.append(input);box.append(label);
  const error=document.createElement('p');error.setAttribute('role','alert');box.append(error);const footer=document.createElement('footer');
  footer.append(button('Vazgeç',()=>box.close()));
  if(node){footer.append(button('Bağlantıya çevir',()=>{const a=document.createElement('a');a.href=node.dataset.mediaUrl!;a.textContent=a.href;node.replaceWith(a);select(null);onChange();box.close();}));footer.append(button('Bloğu kaldır',()=>{node.remove();select(null);onChange();box.close();}));}
  footer.append(button('Ekle / Güncelle',()=>{const html=mediaEmbedHtml(input.value);if(!html){error.textContent='Geçerli bir HTTPS YouTube, Vimeo veya X paylaşım bağlantısı gir.';return;}if(node){node.outerHTML=html;select(null);onChange();}else{box.close();insert(html);return;}box.close();}));box.append(footer);box.showModal();input.focus();
 }
 add.onclick=()=>embedDialog();
 visual.addEventListener('paste',event=>{
  const text=event.clipboardData?.getData('text/plain').trim();if(!text||!parseMediaUrl(text))return;
  const selection=getSelection();const anchor=selection?.anchorNode;const element=anchor?.nodeType===1?anchor as HTMLElement:anchor?.parentElement;
  const block=element?.closest('p,div,li,pre,figure');
  if(element?.closest('a,pre,code,.arena-embed,.arena-gallery')||!selection?.isCollapsed)return;
  if(block&&block!==visual&&(block.textContent||'').trim())return;
  event.preventDefault();insert(mediaEmbedHtml(text));
 });
 edit.onclick=()=>{
  if(!selected||!visual.contains(selected))return;
  const node=selected;if(node.classList.contains('arena-embed')){embedDialog(node);return;}
  let items=[...node.querySelectorAll<HTMLImageElement>('img')].map(img=>({url:img.getAttribute('src')||'',alt:img.alt,caption:img.closest('figure')?.querySelector('figcaption')?.textContent||''}));
  const box=dialog('Galeriyi düzenle');const list=document.createElement('div');box.append(list);
  function render(){list.replaceChildren();items.forEach((item,index)=>{
   const row=document.createElement('div');row.className='editor-media-row';const image=document.createElement('img');image.src=item.url;image.alt='';
   const fields=document.createElement('div');const alt=document.createElement('input');alt.value=item.alt;alt.setAttribute('aria-label',`${index+1}. görsel alternatif metni`);alt.placeholder='Alternatif metin';alt.oninput=()=>item.alt=alt.value;
   const caption=document.createElement('input');caption.value=item.caption;caption.setAttribute('aria-label',`${index+1}. görsel açıklaması`);caption.placeholder='Görsel açıklaması';caption.oninput=()=>item.caption=caption.value;fields.append(alt,caption);
   const actions=document.createElement('div');const up=button('Yukarı',()=>{[items[index-1],items[index]]=[items[index],items[index-1]];render();});up.disabled=index===0;
   const down=button('Aşağı',()=>{[items[index+1],items[index]]=[items[index],items[index+1]];render();});down.disabled=index===items.length-1;
   actions.append(up,down,button('Çıkar',()=>{items.splice(index,1);render();}));row.append(image,fields,actions);list.append(row);
  });}
  render();const footer=document.createElement('footer');footer.append(button('Vazgeç',()=>box.close()),button('Görsel ekle',()=>{if(!items.length){node.remove();select(null);onChange();box.close();gallery.click();return;}const template=document.createElement('template');template.innerHTML=mediaGalleryHtml(items);const replacement=template.content.firstElementChild as HTMLElement;node.replaceWith(replacement);select(null);onChange();box.close();document.dispatchEvent(new CustomEvent('arena-edit-gallery',{detail:replacement}));}),button('Uygula',()=>{if(items.length)node.outerHTML=mediaGalleryHtml(items);else node.remove();select(null);onChange();box.close();}));box.append(footer);box.showModal();
 };
 return {clearSelection:()=>select(null)};
}
