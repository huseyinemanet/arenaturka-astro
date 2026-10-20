import {useEffect,useId,useRef,useState} from 'react';
import {Input} from './ui/input';
import {Button} from './ui/button';
import {IconXmarkOutline12} from 'nucleo-ui-outline-12/components/IconXmarkOutline12';
import {IconPlusOutline12} from 'nucleo-ui-outline-12/components/IconPlusOutline12';
import {NUCLEO_STROKE_WIDTH} from '../lib/nucleo-manifest.mjs';
import '../styles/post-tag-picker.css';

type Tag={id?:number;name:string;normalized?:string};
type SearchResult={items:Tag[];exact:Tag|null;total:number};
const nameKey=(name:string)=>name.replace(/^#+/,'').normalize('NFC').trim().toLocaleLowerCase('tr');
const label=(tag:Tag)=>tag.name.replace(/^#+/,'');
export default function PostTagPicker({initialTags}:{initialTags:Tag[]}){
 const [selected,setSelected]=useState(initialTags),[query,setQuery]=useState(''),[result,setResult]=useState<SearchResult|null>(null);
 const [open,setOpen]=useState(false),[loading,setLoading]=useState(true),[error,setError]=useState(''),[active,setActive]=useState(-1),[ready,setReady]=useState(false),[notice,setNotice]=useState('');
 const input=useRef<HTMLInputElement>(null),host=useRef<HTMLDivElement>(null),first=useRef(true);
 const id=useId(),listId=id+'-options',helpId=id+'-help';
 const term=query.replace(/^#+/,'').normalize('NFC').trim();
 const available=(result?.items||[]).filter(t=>!selected.some(s=>s.id===t.id||nameKey(s.name)===nameKey(t.name)));
 const exactSelected=selected.some(t=>nameKey(t.name)===nameKey(term)||t.normalized===nameKey(term));
 const canCreate=!!term&&term.length<=120&&!/[,\n\r]/.test(term)&&!result?.exact&&!exactSelected;
 const exactMissing=result?.exact&&!selected.some(t=>t.id===result.exact?.id)&&!available.some(t=>t.id===result.exact?.id)?result.exact:null;
 const options=[...(exactMissing?[exactMissing]:[]),...available,...(canCreate?[{name:term}]:[])];
 useEffect(()=>{
  setReady(true);
  const dismiss=(event:Event)=>{if(event.target instanceof Node&&!host.current?.contains(event.target)){setOpen(false);setActive(-1);}};
  document.addEventListener('pointerdown',dismiss);document.addEventListener('focusin',dismiss);
  return ()=>{document.removeEventListener('pointerdown',dismiss);document.removeEventListener('focusin',dismiss);};
 },[]);
 useEffect(()=>{if(open&&active>=0)document.getElementById(id+'-option-'+active)?.scrollIntoView({block:'nearest'});},[active,open,id]);
 useEffect(()=>{
  if(first.current){first.current=false;return;}
  host.current?.closest('form')?.dispatchEvent(new Event('change',{bubbles:true}));
 },[selected]);
 useEffect(()=>{
  const controller=new AbortController();setLoading(true);setResult(null);setError('');setActive(-1);
  const timeout=setTimeout(async()=>{
   try{
    const response=await fetch('/api/tags?q='+encodeURIComponent(query),{headers:{Accept:'application/json'},signal:controller.signal});
    if(response.redirected||!response.ok||!response.headers.get('content-type')?.includes('application/json'))throw new Error('Etiketler yüklenemedi. Oturumunu ve bağlantını kontrol et.');
    const data=await response.json();if(!Array.isArray(data.items))throw new Error('Etiketler yüklenemedi.');
    setResult(data);setLoading(false);
   }catch(cause){if(!controller.signal.aborted){setError(cause instanceof Error?cause.message:'Etiketler yüklenemedi.');setLoading(false);}}
  },180);
  return ()=>{clearTimeout(timeout);controller.abort();};
 },[query]);
 function choose(tag:Tag){
  if(selected.length>=50){setNotice('Bir habere en fazla 50 etiket ekleyebilirsin.');return;}
  setSelected(current=>current.some(t=>tag.id?t.id===tag.id:nameKey(t.name)===nameKey(tag.name))?current:[...current,tag]);setNotice(label(tag)+' seçildi.');setQuery('');setOpen(false);setActive(-1);input.current?.focus();
 }
 return <div className="post-tag-picker" ref={host}>
  <input type="hidden" name="tag_picker" value="1"/>
  {selected.map(tag=><input key={tag.id?'id-'+tag.id:'new-'+tag.name} type="hidden" name={tag.id?'tag_ids':'new_tags'} value={tag.id||tag.name}/>)}
  <div className="post-tag-selected" role="list" aria-label="Seçilen etiketler">{selected.map(tag=><span key={tag.id?'id-'+tag.id:'new-'+tag.name} className="admin-badge post-tag-chip" role="listitem">
   <span>{label(tag)}{!tag.id&&<small> · Yeni</small>}</span><Button type="button" variant="ghost" size="icon-xs" className="post-tag-remove" aria-label={label(tag)+' etiketini kaldır'} disabled={!ready} onClick={()=>{setSelected(current=>current.filter(t=>t!==tag));setNotice(label(tag)+' kaldırıldı.');input.current?.focus();}}><IconXmarkOutline12 strokeWidth={NUCLEO_STROKE_WIDTH} aria-hidden="true"/></Button>
  </span>)}</div>
  <Input ref={input} id={id} data-admin-field="" aria-label="Etiket ara veya ekle" role="combobox" aria-autocomplete="list" aria-expanded={open} aria-controls={listId} aria-activedescendant={open&&active>=0?id+'-option-'+active:undefined} aria-describedby={helpId} autoComplete="off" placeholder="Etiket ara veya ekle…" value={query} disabled={!ready} maxLength={120} className="box-border border-solid text-foreground" onChange={event=>{setQuery(event.target.value);setOpen(true);setActive(-1);setResult(null);setLoading(true);}} onFocus={()=>setOpen(true)} onKeyDown={event=>{
   if(event.key==='Escape'){event.preventDefault();setOpen(false);setActive(-1);return;}
   if(event.key==='ArrowDown'||event.key==='ArrowUp'){event.preventDefault();setOpen(true);setActive(current=>options.length?(current+(event.key==='ArrowDown'?1:-1)+options.length)%options.length:-1);return;}
   if(event.key==='Enter'){event.preventDefault();if(!open||loading||error)return;if(active>=0&&options[active])choose(options[active]);else if(result?.exact&&!exactSelected)choose(result.exact);else if(canCreate&&available.length===0)choose({name:term});}
  }}/>
  {open&&<div data-slot="combobox-popup" className="post-tag-suggestions">
   {loading?<p className="small muted" role="status">Etiketler aranıyor…</p>:error?<p className="small" role="alert">{error}</p>:<>
    <div id={listId} role="listbox" aria-label="Etiket sonuçları">{options.map((tag,index)=><Button type="button" variant="ghost" size="wrap" key={tag.id?'id-'+tag.id:'create'} role="option" aria-selected={active===index} id={id+'-option-'+index} tabIndex={-1} className="post-tag-option text-foreground justify-start text-left" onPointerDown={event=>{event.preventDefault();choose(tag);}} onClick={()=>choose(tag)}>
     {!tag.id&&<IconPlusOutline12 strokeWidth={NUCLEO_STROKE_WIDTH} aria-hidden="true"/>}<span>{tag.id?label(tag):'“'+tag.name+'” etiketini ekle'}</span>
    </Button>)}</div>
    {!options.length&&<p className="small muted" role="status">{exactSelected?'Bu etiket zaten seçili.':term?'Sonuç bulunamadı.':'Başka bir etiket ara.'}</p>}
   </>}
  </div>}
  <p id={helpId} className="small muted post-tag-help">Etiketleri seç veya yenisini ekle. Haberle birlikte kaydedilir.</p>
  <span className="sr-only" role="status" aria-live="polite">{notice}</span>
 </div>;
}
