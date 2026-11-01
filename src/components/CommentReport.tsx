import {useRef,useState,type FormEvent} from 'react';
import {Button} from './ui/button';
import {Textarea} from './ui/textarea';
import {DropdownMenu,DropdownMenuTrigger,DropdownMenuContent,DropdownMenuItem} from './ui/dropdown-menu';
import {Dialog,DialogContent,DialogHeader,DialogTitle,DialogDescription,DialogFooter} from './ui/dialog';
import {IconDotsOutline12} from 'nucleo-ui-outline-12/components/IconDotsOutline12';
import {NUCLEO_STROKE_WIDTH} from '../lib/nucleo-manifest.mjs';

export default function CommentReport({id,csrf}:{id:number;csrf:string}){
 const [open,setOpen]=useState(false),[reason,setReason]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState(''),[sent,setSent]=useState(false);
 const requested=useRef(false),trigger=useRef<HTMLButtonElement>(null);
 async function submit(event:FormEvent<HTMLFormElement>){
  event.preventDefault();if(busy)return;
  if(reason.trim().length<5){setError('En az 5 karakterlik bir gerekçe yaz.');return;}
  setBusy(true);setError('');
  const body=new FormData(event.currentTarget);
  try{const response=await fetch('/yorum-bildir',{method:'POST',body});if(!response.ok)throw new Error(await response.text());setSent(true);}
  catch(e){setError(e instanceof Error?e.message:'Bildirim gönderilemedi. Yeniden dene.');}
  finally{setBusy(false);}
 }
 return <>
  <DropdownMenu onOpenChangeComplete={value=>{if(!value&&requested.current){requested.current=false;setOpen(true);}}}>
   <DropdownMenuTrigger ref={trigger} aria-label="Yorum işlemleri" render={<Button type="button" variant="ghost" size="icon-sm"/>}><IconDotsOutline12 strokeWidth={NUCLEO_STROKE_WIDTH} aria-hidden="true"/></DropdownMenuTrigger>
   <DropdownMenuContent align="end"><DropdownMenuItem onClick={()=>{requested.current=true;setError('');}}>Yorumu bildir</DropdownMenuItem></DropdownMenuContent>
  </DropdownMenu>
  <Dialog open={open} onOpenChange={value=>{if(!busy)setOpen(value);}}>
   <DialogContent finalFocus={trigger} showCloseButton={!busy}>
    <DialogHeader><DialogTitle>{sent?'Bildirimin alındı':'Yorumu bildir'}</DialogTitle><DialogDescription>{sent?'Teşekkürler. Bildirimin moderasyon ekibi tarafından incelenecek.':'Bu yorumu neden bildirdiğini kısaca açıkla.'}</DialogDescription></DialogHeader>
    {sent?<DialogFooter><Button type="button" onClick={()=>setOpen(false)}>Tamam</Button></DialogFooter>:<form onSubmit={submit} className="grid gap-4">
     <input type="hidden" name="id" value={id}/><input type="hidden" name="csrf" value={csrf}/>
     <div className="grid gap-2"><label htmlFor={'report-reason-'+id}>Bildirim nedeni</label><Textarea id={'report-reason-'+id} name="reason" value={reason} onChange={e=>setReason(e.target.value)} minLength={5} maxLength={500} required disabled={busy} rows={4} aria-describedby={'report-help-'+id} placeholder="Spam, hakaret veya başka bir sorun…"/><p id={'report-help-'+id} className="text-xs text-muted-foreground">5–500 karakter · {reason.length}/500</p></div>
     {error&&<p role="alert" className="text-sm text-destructive">{error}</p>}
     <DialogFooter><Button type="button" variant="outline" disabled={busy} onClick={()=>setOpen(false)}>Vazgeç</Button><Button type="submit" disabled={busy}>{busy?'Gönderiliyor…':'Bildirimi gönder'}</Button></DialogFooter>
    </form>}
   </DialogContent>
  </Dialog>
 </>;
}
