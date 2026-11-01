import {buttonVariants} from "../lib/control-variants";
import {useEffect,useRef,useState} from 'react';
import {createPortal} from 'react-dom';
import {Tooltip,TooltipContent,TooltipProvider,TooltipTrigger} from './ui/tooltip';
import emojis from '../lib/comment-emojis.json';
import '../styles/comment-composer.css';

type Emoji=typeof emojis[number]&{src?:string;tooltip?:string;enabled?:boolean;size?:number};
const source=(e:Emoji)=>e.src||`/tema/smileys/${e.file}.svg`;
const escape=(text:string)=>text.replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#039;'}[char]!));
const imageHTML=(emoji:Emoji)=>`<img data-comment-emoji="${emoji.file}" src="${escape(source(emoji))}" alt="${escape(emoji.code)}" title="${escape(emoji.tooltip||emoji.label)}" width="18" height="18" contenteditable="false" draggable="false" style="display:inline-block;width:1.2em;height:1.2em;vertical-align:-.2em;margin:0 .2em"/>`;
const known=new Map<string,Emoji>(emojis.map(emoji=>[emoji.file,emoji]));

// Keep form submission plain text. Only our known image tokens become smiley codes.
function textFrom(node:Node):string{
 if(node.nodeType===Node.TEXT_NODE)return node.textContent||'';
 if(!(node instanceof Element))return '';
 if(node.tagName==='IMG'){const emoji=known.get(node.getAttribute('data-comment-emoji')||'');return emoji?' '+emoji.code+' ':'';}
 if(node.tagName==='BR')return '\n';
 const text=Array.from(node.childNodes).map(textFrom).join('');
 return /^(DIV|P)$/.test(node.tagName)?'\n'+text:text;
}
function valueFrom(editor:HTMLElement){if(editor.childNodes.length===1&&editor.firstChild instanceof HTMLBRElement)return '';return Array.from(editor.childNodes).map(textFrom).join('').replace(/\u00a0/g,' ');}

function Composer({host}:{host:HTMLElement}){
 const [catalog]=useState<Emoji[]>(()=>{try{const items=JSON.parse(host.dataset.emojiCatalog||'null')||emojis;items.forEach((e:Emoji)=>known.set(e.file,e));return items;}catch{return emojis;}});
 const editorRef=useRef<HTMLDivElement>(null),selection=useRef<Range|null>(null);
 const area=host.closest('form')?.querySelector<HTMLTextAreaElement>('textarea[name="comment"]');
 const [ready,setReady]=useState(false),[count,setCount]=useState(area?.value.length||0);
 const countId=(area?.id||'public-comment')+'-count';
 useEffect(()=>{
  const editor=editorRef.current;if(!editor||!area)return;
  const focused=document.activeElement===area,caret=area.selectionStart;
  const form=area.form!,label=form.querySelector<HTMLLabelElement>(`label[for="${area.id}"]`);
  const required=area.required,oldLabel=label?.htmlFor;
  editor.className=area.className.replace(/(?:^|\s)flex(?=\s|$)/g,' block')+' min-h-16 whitespace-pre-wrap break-words leading-6';
  editor.style.display='block';editor.style.height='auto';editor.style.overflowWrap='anywhere';editor.textContent=area.value;
  editor.id=area.id+'-visual';label?.setAttribute('for',editor.id);
  if(focused){editor.focus({preventScroll:true});const range=document.createRange();if(editor.firstChild)range.setStart(editor.firstChild,Math.min(caret,editor.textContent?.length||0));else range.selectNodeContents(editor);range.collapse(true);const selection=window.getSelection();selection?.removeAllRanges();selection?.addRange(range);}
  editor.setAttribute('aria-required',String(required));
  area.required=false;area.hidden=true;area.style.setProperty('display','none','important');
  const remember=()=>{const current=window.getSelection();if(current?.rangeCount&&editor.contains(current.anchorNode)&&editor.contains(current.focusNode))selection.current=current.getRangeAt(0).cloneRange();};
  let lastHTML=editor.innerHTML,composing=false;
  const sync=()=>{
   if(composing)return;
   const value=valueFrom(editor);
   if(area.maxLength>=0&&value.length>area.maxLength&&value.length>area.value.length){
    editor.innerHTML=lastHTML;
    const range=document.createRange();range.selectNodeContents(editor);range.collapse(false);
    const current=window.getSelection();current?.removeAllRanges();current?.addRange(range);
   }
   area.value=valueFrom(editor);lastHTML=editor.innerHTML;setCount(area.value.length);editor.removeAttribute('aria-invalid');remember();
  };
  const compositionStart=()=>{composing=true;};
  const compositionEnd=()=>{composing=false;sync();};
  const restore=()=>{if(area.value!==valueFrom(editor)){editor.textContent=area.value;lastHTML=editor.innerHTML;selection.current=null;}setCount(area.value.length);};
  const validate=(event:Event)=>{
   composing=false;sync();const length=area.value.trim().length;
   if((required&&length===0)||(length>0&&length<area.minLength)||(area.maxLength>=0&&length>area.maxLength)){
    event.preventDefault();event.stopImmediatePropagation();editor.setAttribute('aria-invalid','true');editor.focus();
    const feedback=form.querySelector<HTMLElement>('.comment-feedback');
    if(feedback){feedback.textContent=`Yorumun ${area.minLength}–${area.maxLength} karakter arasında olmalı.`;delete feedback.dataset.success;}
   }
  };
  const reset=()=>requestAnimationFrame(()=>{editor.replaceChildren();lastHTML='';composing=false;area.value='';setCount(0);selection.current=null;editor.removeAttribute('aria-invalid');});
  editor.addEventListener('compositionstart',compositionStart);editor.addEventListener('compositionend',compositionEnd);editor.addEventListener('input',sync);document.addEventListener('selectionchange',remember);
  area.addEventListener('input',restore);form.addEventListener('submit',validate,true);form.addEventListener('reset',reset);
  setCount(area.value.length);setReady(true);
  return()=>{editor.removeEventListener('compositionstart',compositionStart);editor.removeEventListener('compositionend',compositionEnd);editor.removeEventListener('input',sync);document.removeEventListener('selectionchange',remember);area.removeEventListener('input',restore);form.removeEventListener('submit',validate,true);form.removeEventListener('reset',reset);area.required=required;area.hidden=false;area.style.removeProperty('display');if(label&&oldLabel)label.htmlFor=oldLabel;};
 },[area]);
 const restoreSelection=()=>{
  const editor=editorRef.current;if(!editor)return;
  editor.focus({preventScroll:true});const current=window.getSelection();if(!current)return;
  const range=selection.current&&editor.contains(selection.current.commonAncestorContainer)?selection.current:document.createRange();
  if(range!==selection.current){range.selectNodeContents(editor);range.collapse(false);}
  current.removeAllRanges();current.addRange(range);
 };
 const insert=(emoji:Emoji)=>{
  const editor=editorRef.current;if(!editor||!area)return;
  restoreSelection();const current=window.getSelection();const selected=current?.rangeCount?Array.from(current.getRangeAt(0).cloneContents().childNodes).map(textFrom).join(''):'';
  if(area.maxLength>=0&&valueFrom(editor).length-selected.length+emoji.code.length+2>area.maxLength)return;
  // Browser editing commands preserve native undo and treat the SVG as one item.
  document.execCommand('insertHTML',false,imageHTML(emoji));area.value=valueFrom(editor);setCount(area.value.length);
 };
 const plainPaste=(event:React.ClipboardEvent<HTMLDivElement>)=>{
  event.preventDefault();const editor=editorRef.current;if(!editor||!area)return;
  const text=event.clipboardData.getData('text/plain'),current=window.getSelection();
  const selected=current?.rangeCount?Array.from(current.getRangeAt(0).cloneContents().childNodes).map(textFrom).join(''):'';
  if(area.maxLength>=0&&valueFrom(editor).length-selected.length+text.length>area.maxLength)return;
  document.execCommand('insertText',false,text);
 };
 return <>
  <div role="group" aria-label="Yorumuna emoji ekle" tabIndex={0} className="comment-emoji-strip flex gap-0 py-2" hidden={!ready}>
   {catalog.filter(e=>e.enabled!==false).map(emoji=><Tooltip key={emoji.file}>
    <TooltipTrigger type="button" aria-label={`${emoji.label} ekle`} data-slot="button" data-variant="ghost" data-size="icon-sm" className={buttonVariants({variant:"ghost",size:"icon-sm"})} style={{minWidth:(emoji.size||22)+10,minHeight:(emoji.size||22)+10}} onMouseDown={event=>event.preventDefault()} onClick={()=>insert(emoji)}>
     <img src={source(emoji)} alt="" width={22} height={22} style={{width:emoji.size||22,height:emoji.size||22}}/>
    </TooltipTrigger>
    <TooltipContent><img src={source(emoji)} alt="" width={18} height={18}/>{emoji.tooltip||emoji.label}</TooltipContent>
   </Tooltip>)}
  </div>
  <div ref={editorRef} contentEditable role="textbox" aria-label="Yorumun" aria-multiline="true" aria-placeholder={area?.placeholder} data-placeholder={area?.placeholder} data-empty={count===0?'true':undefined} aria-describedby={countId} spellCheck suppressContentEditableWarning onPaste={plainPaste} onDrop={event=>event.preventDefault()} onBeforeInput={event=>{
   const editor=editorRef.current,native=event.nativeEvent as InputEvent;
   if(editor&&area&&native.data&&!native.isComposing&&area.maxLength>=0){const selected=window.getSelection()?.toString().length||0;if(valueFrom(editor).length-selected+native.data.length>area.maxLength)event.preventDefault();}
  }}/>
  <output id={countId} className="comment-character-count" data-comment-count="" hidden={!ready}>{new Intl.NumberFormat('tr-TR').format(count)} / {new Intl.NumberFormat('tr-TR').format(area?.maxLength||5000)} karakter</output>
 </>;
}
export default function CommentComposer(){
 const [hosts,setHosts]=useState<HTMLElement[]>([]);
 useEffect(()=>{setHosts(Array.from(document.querySelectorAll<HTMLElement>('[data-comment-emojis]')));},[]);
 return <TooltipProvider delay={280}>{hosts.map((host,index)=>createPortal(<Composer host={host}/>,host,String(index)))}</TooltipProvider>;
}
