import {useEffect,useRef,useState} from 'react';
import {Button} from './ui/button';
import {Dialog,DialogContent,DialogHeader,DialogTitle,DialogDescription,DialogFooter,DialogClose} from './ui/dialog';
import {publishDraftSelection,BULK_PUBLISH_LIMIT,type DraftSelection,type PublishOutcome} from '../lib/bulk-publish';

type Props={visible:DraftSelection[];matching:DraftSelection[];total:number;csrf:string};
export default function BulkPublishDrafts({visible,matching,total,csrf}:Props){
 const [selected,setSelected]=useState<number[]>([]),[open,setOpen]=useState(false),[running,setRunning]=useState(false),[results,setResults]=useState<PublishOutcome[]>([]),[planned,setPlanned]=useState(0),[finished,setFinished]=useState(false),[error,setError]=useState(''),[completed,setCompleted]=useState<number[]>([]);
 const stop=useRef(false),controller=useRef<AbortController|null>(null),busy=useRef(false),selectAll=useRef<HTMLInputElement>(null);
 const candidates=new Map([...matching,...visible].map(entry=>[entry.id,entry]));
 const published=new Set(completed);
 const available=visible.filter(entry=>!published.has(entry.id));
 const count=available.filter(entry=>selected.includes(entry.id)).length;
 useEffect(()=>{
  const change=(event:Event)=>{
   const target=event.target;
   if(!(target instanceof HTMLInputElement)||!target.matches('[data-draft-select]')||busy.current)return;
   const id=Number(target.value);
   setSelected(previous=>target.checked?[...new Set([...previous,id])].slice(0,BULK_PUBLISH_LIMIT):previous.filter(value=>value!==id));setFinished(false);
  };
  document.addEventListener('change',change);
  return()=>{document.removeEventListener('change',change);controller.current?.abort();};
 },[]);
 useEffect(()=>{
  document.querySelectorAll<HTMLInputElement>('[data-draft-select]').forEach(input=>{const id=Number(input.value);input.checked=selected.includes(id);input.disabled=running||published.has(id);const row=input.closest('tr');row?.classList.toggle('draft-row-selected',selected.includes(id));row?.classList.toggle('draft-row-published',published.has(id));});
  if(selectAll.current)selectAll.current.indeterminate=count>0&&count<available.length;
 },[selected,running,results,count,available.length]);
 useEffect(()=>{
  if(!running)return;
  const warn=(event:BeforeUnloadEvent)=>{event.preventDefault();event.returnValue='';};
  window.addEventListener('beforeunload',warn);return()=>window.removeEventListener('beforeunload',warn);
 },[running]);
 const start=async()=>{
  if(busy.current)return;
  const entries=selected.map(id=>candidates.get(id)).filter((entry):entry is DraftSelection=>!!entry);
  if(entries.length!==selected.length||!entries.length)return;
  busy.current=true;stop.current=false;controller.current=new AbortController();setRunning(true);setOpen(false);setFinished(false);setResults([]);setPlanned(entries.length);setError('');
  try{await publishDraftSelection(entries,csrf,{signal:controller.current.signal,stopped:()=>stop.current,progress:result=>{setResults(previous=>[...previous,result]);if(result.ok){setCompleted(previous=>[...previous,result.id]);setSelected(previous=>previous.filter(id=>id!==result.id));}}});}catch{setError('İşlem başlatılamadı. Seçiminizi kontrol edin.');}
  finally{busy.current=false;setRunning(false);setFinished(true);}
 };
 const successes=results.filter(r=>r.ok).length,failures=results.filter(r=>!r.ok);
 return <div className="draft-bulk" aria-label="Toplu yayınlama">
  <div className="draft-bulk-toolbar">
   <label className="draft-bulk-select"><input ref={selectAll} type="checkbox" checked={available.length>0&&count===available.length} disabled={running||!available.length} onChange={event=>{setFinished(false);setSelected(event.target.checked?previous=>[...new Set([...previous,...available.map(e=>e.id)])].slice(0,BULK_PUBLISH_LIMIT):previous=>previous.filter(id=>!available.some(e=>e.id===id)));}}/><span>{selected.length?`${selected.length} taslak seçildi`:'Bu sayfadakileri seç'}</span></label>
   <div className="draft-bulk-actions">
    {!running&&selected.length>0&&<Button variant="ghost" size="sm" onClick={()=>setSelected([])}>Seçimi kaldır</Button>}
    {running?<Button variant="outline" size="sm" onClick={()=>{stop.current=true;}}>Kalanları durdur</Button>:<Button size="sm" disabled={!selected.length} onClick={()=>setOpen(true)}>Seçilenleri yayımla{selected.length>0?` (${selected.length})`:''}</Button>}
   </div>
  </div>
  {!running&&!finished&&total>visible.length&&<div className="draft-bulk-all">{matching.every(e=>selected.includes(e.id)||published.has(e.id))?<span>{total>BULK_PUBLISH_LIMIT?'İlk 100 taslak seçildi.':'Filtreye uyan tüm taslaklar seçildi.'}</span>:<button type="button" onClick={()=>{setSelected(matching.filter(e=>!published.has(e.id)).map(e=>e.id));setFinished(false);}}>{total>BULK_PUBLISH_LIMIT?'Filtreye uyan ilk 100 taslağı seç':`Filtreye uyan ${total} taslağın tümünü seç`}</button>}</div>}
  {(running||finished)&&<div className="draft-bulk-progress" role="status" aria-live="polite"><span>{running?`${results.length} / ${planned} işlendi`:`${successes} haber yayımlandı${failures.length?`, ${failures.length} haber yayımlanamadı`:''}${results.length<planned?`, ${planned-results.length} haber işlenmedi`:''}.`}</span>{running&&<><progress max={planned} value={results.length} aria-label="Yayınlama ilerlemesi"/><small>İşlem sürerken bu sekmeyi açık tutun.</small></>}{finished&&<Button variant="outline" size="sm" onClick={()=>location.reload()}>Listeyi yenile</Button>}</div>}
  {error&&<p role="alert" className="draft-bulk-error">{error}</p>}
  {!running&&failures.length>0&&<ul className="draft-bulk-failures">{failures.map(result=><li key={result.id}><strong>{result.title}</strong><span>{result.message}</span></li>)}</ul>}
  <Dialog open={open} onOpenChange={setOpen}>
   <DialogContent className="sm:max-w-lg"><DialogHeader><DialogTitle>{selected.length} taslak yayımlansın mı?</DialogTitle><DialogDescription>Seçilen haberler sitede herkese açık olacak. Değişmiş veya yayın koşullarını karşılamayan haberler atlanacak.</DialogDescription></DialogHeader>
    <ul className="draft-bulk-confirm-list">{selected.map(id=><li key={id}>{candidates.get(id)?.title}</li>)}</ul>
    <DialogFooter><DialogClose render={<Button variant="outline"/>}>Vazgeç</DialogClose><Button onClick={start}>Evet, {selected.length} haberi yayımla</Button></DialogFooter>
   </DialogContent>
  </Dialog>
 </div>;
}
