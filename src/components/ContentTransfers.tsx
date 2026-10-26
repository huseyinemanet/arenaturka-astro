import {useEffect,useRef,useState} from 'react';
import {number as formatNumber} from '../lib/format.mjs';
import {relativeTime,absoluteTime} from '../lib/relative-time.mjs';
import {Button} from './ui/button';
import {Label} from './ui/label';
import {IconArrowUpFromLineOutline12} from 'nucleo-ui-outline-12/components/IconArrowUpFromLineOutline12';
import {IconArrowDownToLineOutline12} from 'nucleo-ui-outline-12/components/IconArrowDownToLineOutline12';
import {IconArrowRotateClockwiseOutline12} from 'nucleo-ui-outline-12/components/IconArrowRotateClockwiseOutline12';
import {NUCLEO_STROKE_WIDTH} from '../lib/nucleo-manifest.mjs';
import {Dialog,DialogContent,DialogHeader,DialogTitle,DialogDescription,DialogFooter,DialogClose} from './ui/dialog';

type Transfer={id:string;direction:string;status:string;filename:string;size:number;received:number;version:number;created_at:number;summary:Record<string,any>;job?:{phase:string;processed:number;total:number;status:string}|null};
type Props={csrf:string;initial:Transfer[];authors:{id:number;display_name:string}[];workerHealthy:boolean};
const bytes=(n:number)=>new Intl.NumberFormat('tr-TR',{maximumFractionDigits:1}).format(n/1024/1024)+' MB';
const labels:Record<string,string>={uploading:'Yükleme bekliyor',queued:'Sırada',checking:'Kontrol ediliyor',preview:'Kontrol tamamlandı',importing:'Aktarılıyor',exporting:'Hazırlanıyor',ready:'İndirilmeye hazır',completed:'Tamamlandı',failed:'Tamamlanamadı',cancelled:'Durduruldu',expired:'Süresi doldu'};
const kinds:Record<string,string>={posts:'Haber',pages:'Sayfa',categories:'Kategori',tags:'Etiket',media:'Görsel',albums:'Albüm'};
const active=(t:Transfer)=>['queued','checking','importing','exporting'].includes(t.status);
async function digest(blob:Blob){const data=await crypto.subtle.digest('SHA-256',await blob.arrayBuffer());return [...new Uint8Array(data)].map(b=>b.toString(16).padStart(2,'0')).join('');}
export default function ContentTransfers({csrf,initial,authors,workerHealthy}:Props){
 const [now,setNow]=useState(Date.now);
 useEffect(()=>{const timer=setInterval(()=>setNow(Date.now()),60000);return()=>clearInterval(timer);},[]);
 const [transfers,setTransfers]=useState(initial),[worker,setWorker]=useState(workerHealthy),[posts,setPosts]=useState(true),[pages,setPages]=useState(true),[files,setFiles]=useState(true),[file,setFile]=useState<File|null>(null),[resume,setResume]=useState<Transfer|null>(null),[uploading,setUploading]=useState(false),[uploadProgress,setUploadProgress]=useState(0),[busy,setBusy]=useState(false),[message,setMessage]=useState(''),[preview,setPreview]=useState<Transfer|null>(null),[issues,setIssues]=useState<{kind:string;source_id:string;detail:string;label?:string}[]>([]),[author,setAuthor]=useState('');
 const previewTitle=useRef<HTMLHeadingElement>(null),input=useRef<HTMLInputElement>(null),abort=useRef<AbortController|null>(null),uploadBusy=useRef(false),mounted=useRef(true);
 const refresh=async(signal?:AbortSignal)=>{const response=await fetch('/api/content-transfers',{signal,headers:{Accept:'application/json'}});if(!response.ok)throw new Error('İşlem bilgileri alınamadı. Oturumunuzu kontrol edin.');const data=await response.json();if(mounted.current){setTransfers(data.transfers);setWorker(data.worker.healthy);}};
 const action=async(body:Record<string,unknown>)=>{const response=await fetch('/api/content-transfers',{method:'POST',headers:{'Content-Type':'application/json','X-CSRF-Token':csrf},body:JSON.stringify(body)});const data=await response.json();if(!response.ok||!data.ok)throw new Error(data.message||'İşlem tamamlanamadı.');return data.transfer as Transfer;};
 useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;abort.current?.abort();};},[]);
 const pending=transfers.some(active);
 useEffect(()=>{if(!pending)return;const controller=new AbortController();let timer:ReturnType<typeof setTimeout>;let done=false;const poll=async()=>{if(!document.hidden)try{await refresh(controller.signal);}catch{if(!done)setMessage('İlerleme bilgisi alınamadı. Sunucudaki iş devam ediyor olabilir; listeyi yenileyin.');}if(!done)timer=setTimeout(poll,2500);};timer=setTimeout(poll,1000);return()=>{done=true;clearTimeout(timer);controller.abort();};},[pending]);
 useEffect(()=>{if(!uploading)return;const warn=(e:BeforeUnloadEvent)=>{e.preventDefault();e.returnValue='';};window.addEventListener('beforeunload',warn);return()=>window.removeEventListener('beforeunload',warn);},[uploading]);
 const perform=async(body:Record<string,unknown>)=>{if(busy)return;setBusy(true);setMessage('');try{await action(body);await refresh();}catch(error){setMessage((error as Error).message);}finally{setBusy(false);}};
 const upload=async()=>{
  if(uploadBusy.current||!file)return;
  if(file.size>500*1024*1024||file.size<512||!file.name.endsWith('.arena')){setMessage('En fazla 500 MB boyutunda bir .arena dosyası seçin.');return;}
  uploadBusy.current=true;setUploading(true);setMessage('');abort.current=new AbortController();const signal=abort.current.signal;
  try{
   let transfer=resume;
   if(transfer){if(transfer.filename!==file.name||transfer.size!==file.size)throw new Error('Devam etmek için daha önce yüklediğiniz aynı dosyayı seçin.');const response=await fetch('/api/content-transfers/'+transfer.id,{signal});if(!response.ok)throw new Error('Yükleme kaydı alınamadı.');const data=await response.json();transfer=data.transfer;if(transfer?.status!=='uploading')throw new Error('Bu yükleme artık açık değil.');for(const chunk of data.chunks){if(await digest(file.slice(chunk.offset,chunk.offset+chunk.size))!==chunk.sha)throw new Error('Seçilen dosya önceki yüklemeyle aynı değil. Yeni bir yükleme başlatın.');}}
   else transfer=await action({action:'upload',filename:file.name,size:file.size});
   setResume(transfer);await refresh(signal);let offset=transfer!.received;
   setUploadProgress(offset/file.size*100);
   while(offset<file.size){if(signal.aborted)throw new Error('Yükleme duraklatıldı. Aynı dosyayı seçerek devam edebilirsiniz.');const part=file.slice(offset,offset+4*1024*1024);const sha=await digest(part);const response=await fetch('/api/content-transfers/'+transfer!.id,{method:'PUT',headers:{'X-CSRF-Token':csrf,'X-Upload-Offset':String(offset),'X-Chunk-Sha256':sha},body:part,signal});const data=await response.json();if(!response.ok)throw new Error(data.message||'Dosya parçası yüklenemedi.');offset=data.received;setUploadProgress(offset/file.size*100);}
   await action({action:'finish',id:transfer!.id});setFile(null);setResume(null);if(input.current)input.current.value='';await refresh();setMessage('Yükleme tamamlandı. Dosya arka planda kontrol ediliyor.');
  }catch(error){if(mounted.current)setMessage(signal.aborted?'Yükleme duraklatıldı. Aynı dosyayla devam edebilirsiniz.':(error as Error).message);if(mounted.current)await refresh().catch(()=>{});}
  finally{uploadBusy.current=false;if(mounted.current)setUploading(false);}
 };
 const review=async(transfer:Transfer)=>{setMessage('');try{const response=await fetch('/api/content-transfers/'+transfer.id);if(!response.ok)throw new Error('Önizleme alınamadı.');const data=await response.json();setPreview(data.transfer);setIssues(data.issues);setAuthor('');}catch(error){setMessage((error as Error).message);}};
 return <div className="content-transfer-ui">
  <header className="transfer-heading"><div><h2 className="admin-section-title">İçerik aktarımı</h2><p className="admin-section-description">İçeriklerini taşı, mevcut kayıtlarını koru.</p></div></header>
  {!worker&&<div className="transfer-notice" role="status">Arka plan çalışanı şu anda bağlı değil. Hazırlama ve aktarma işleri çalışan bağlandığında devam eder.</div>}
  {message&&<div className="transfer-notice" role="status">{message}</div>}
  <div className="transfer-grid">
   <section className="transfer-card" aria-labelledby="export-title"><h3 id="export-title">Dışa aktar</h3><p>Tek bir ArenaTurka paketi oluştur.</p>
    <div className="transfer-options">{[[posts,setPosts,'Haberler'],[pages,setPages,'Sayfalar'],[files,setFiles,'Görsel dosyalarını dahil et']].map(([checked,set,label])=><label key={String(label)}><input type="checkbox" checked={checked as boolean} onChange={e=>(set as typeof setPosts)(e.target.checked)}/><span>{String(label)}</span></label>)}</div>
    <small>Kategoriler, etiketler ve albüm bağlantıları pakete eklenir. Hesap ve ödeme bilgileri aktarılmaz. Tek görsel en fazla 100 MB olabilir.</small>
    <Button disabled={busy||transfers.some(t=>t.direction==='export'&&active(t))||!posts&&!pages&&!files} onClick={()=>perform({action:'export',posts,pages,files})}>Paketi hazırla</Button>
   </section>
   <section className="transfer-card" aria-labelledby="import-title"><h3 id="import-title">İçeri aktar</h3><p>Önce kontrol et, sonra taslak olarak aktar.</p>
    <div className="transfer-file"><Label htmlFor="content-transfer-file">ArenaTurka paketi <span>En fazla 500 MB</span></Label><input ref={input} id="content-transfer-file" type="file" accept=".arena" hidden disabled={uploading} onChange={e=>{setFile(e.target.files?.[0]||null);setMessage('');}}/><div className="transfer-file-picker"><Button variant="outline" size="sm" disabled={uploading} onClick={()=>input.current?.click()}>Dosya seç</Button><span>{file?file.name:'Dosya seçilmedi'}</span></div>{file&&<small>{file.name} · {bytes(file.size)}</small>}{resume&&<small>Devam edilecek yükleme: {resume.filename}</small>}</div>
    {uploading&&<div className="transfer-upload-progress" role="status"><progress value={uploadProgress} max={100} aria-label="Dosya yükleme ilerlemesi"/><span>%{Math.round(uploadProgress)} yüklendi</span></div>}
    <small>Yüklerken sekmeyi açık tut. Kontrol ve aktarma başladıktan sonra kapatabilirsin.</small>
    <div className="transfer-buttons">{uploading?<Button variant="outline" onClick={()=>abort.current?.abort()}>Yüklemeyi duraklat</Button>:<Button disabled={!file||busy} onClick={upload}>{resume?'Yüklemeye devam et':'Yükle ve kontrol et'}</Button>}{resume&&!uploading&&<Button variant="ghost" onClick={()=>setResume(null)}>Yeni yükleme</Button>}</div>
   </section>
  </div>
  <section className="transfer-history" aria-labelledby="transfer-history-title"><div className="transfer-history-heading"><div><h3 id="transfer-history-title">Son işlemler</h3><p>İçeri ve dışa aktarımlarının durumu.</p></div><Button variant="outline" size="sm" onClick={()=>refresh().catch(error=>setMessage(error.message))}><IconArrowRotateClockwiseOutline12 strokeWidth={NUCLEO_STROKE_WIDTH} aria-hidden="true"/>Yenile</Button></div>
   {!transfers.length&&<div className="transfer-empty">Henüz bir aktarım işlemi yok.</div>}
   {transfers.map(transfer=><article key={transfer.id} className="transfer-history-row"><span className={"transfer-direction transfer-direction-"+transfer.direction} aria-hidden="true">{transfer.direction==='export'?<IconArrowUpFromLineOutline12 strokeWidth={NUCLEO_STROKE_WIDTH}/>:<IconArrowDownToLineOutline12 strokeWidth={NUCLEO_STROKE_WIDTH}/>}</span><div className="transfer-history-main"><div className="transfer-history-name"><strong>{transfer.direction==='export'?'Dışa aktarma':'İçeri aktarma'}</strong><span className={'admin-badge transfer-state state-'+transfer.status}>{labels[transfer.status]||transfer.status}</span></div><div className="transfer-meta"><span className="transfer-filename" title={transfer.filename}>{transfer.filename}</span>{transfer.size>0&&<span>{bytes(transfer.size)}</span>}<time dateTime={new Date(transfer.created_at).toISOString()} title={absoluteTime(new Date(transfer.created_at))} suppressHydrationWarning>{relativeTime(new Date(transfer.created_at),now)}</time></div>
    {active(transfer)&&<div className="transfer-job-progress"><span>{transfer.job?.phase||'İşlem bekliyor'}</span><progress max={transfer.job?.total||1} value={transfer.job?.processed||0} aria-label="Arka plan işlemi ilerlemesi"/></div>}
    {transfer.status==='uploading'&&<small>{bytes(transfer.received)} / {bytes(transfer.size)} yüklendi</small>}
    {typeof transfer.summary.error==='string'&&transfer.summary.error&&<span className="transfer-error">{transfer.summary.error}</span>}
    {['preview','completed','cancelled'].includes(transfer.status)&&<div className="transfer-result"><span><strong>{formatNumber((transfer.status==='preview'?transfer.summary.new:transfer.summary.created)||0)}</strong> {transfer.status==='preview'?'yeni':'eklendi'}</span><span><strong>{formatNumber(transfer.summary.existing||0)}</strong> {transfer.status==='preview'?'mevcut':'mevcut kayıt korundu'}</span><span><strong>{formatNumber((transfer.summary.invalid||0)+(transfer.status!=='preview'&&typeof transfer.summary.error==='number'?transfer.summary.error:0))}</strong> {transfer.status==='preview'?'sorunlu':'atlandı'}</span></div>}
   </div><div className="transfer-row-actions">
    {transfer.status==='ready'&&<Button asChild size="sm"><a href={'/api/content-transfers/'+transfer.id+'?download=1'}>İndir · {bytes(transfer.size)}</a></Button>}
    {['preview','completed','cancelled'].includes(transfer.status)&&<Button variant={transfer.status==='preview'?'default':'outline'} size="sm" onClick={()=>review(transfer)}>{transfer.status==='preview'?'Önizlemeyi incele':'Sonucu görüntüle'}</Button>}
    {transfer.status==='uploading'&&!uploading&&<Button variant="outline" size="sm" onClick={()=>{setResume(transfer);setFile(null);if(input.current){input.current.value='';input.current.click();}}}>Yüklemeye devam et</Button>}
    {transfer.status==='failed'&&<Button variant="outline" size="sm" disabled={busy} onClick={()=>perform({action:'retry',id:transfer.id})}>Yeniden dene</Button>}
    {['uploading','queued','checking','importing','exporting','preview','failed'].includes(transfer.status)&&<Button variant="ghost" size="sm" disabled={busy||uploading} onClick={()=>perform({action:'cancel',id:transfer.id})}>Durdur</Button>}
   </div></article>)}
  </section>
  <p className="transfer-footnote">Paketler 24 saat saklanır. Yalnızca içerik taşınır.</p>
  <Dialog open={!!preview} onOpenChange={open=>{if(!open)setPreview(null);}}><DialogContent initialFocus={previewTitle} className="flex max-h-[calc(100dvh-2rem)] flex-col overflow-hidden sm:max-w-xl"><DialogHeader><DialogTitle ref={previewTitle} tabIndex={-1}>{preview?.status==='completed'?'Aktarım sonucu':'Aktarım önizlemesi'}</DialogTitle><DialogDescription>Mevcut kayıtlar korunur. Yeni haberler ve sayfalar taslak olarak eklenir; sayfalar footer’da görünmez.</DialogDescription></DialogHeader>
   <div className="transfer-preview-body"><table className="transfer-preview-table"><thead><tr><th>İçerik</th><th>Yeni / eklenen</th><th>Mevcut</th><th>Atlanan</th></tr></thead><tbody>{Object.entries(preview?.summary.kinds||{}).map(([kind,counts])=>{const c=counts as Record<string,number>;return <tr key={kind}><td>{kinds[kind]||kind}</td><td>{formatNumber((c.new||0)+(c.created||0))}</td><td>{formatNumber(c.existing||0)}</td><td>{formatNumber((c.invalid||0)+(c.error||0))}</td></tr>;})}</tbody></table>
    {issues.length>0&&<div className="transfer-issues"><strong>Kontrol gerektiren kayıtlar</strong><ul>{issues.map((issue,i)=><li key={i}><strong>{issue.label||`${kinds[issue.kind]||issue.kind} ${issue.source_id}`}</strong><span>{issue.detail}</span></li>)}</ul><small>En fazla ilk 20 sorun gösterilir.</small></div>}
    {preview?.status==='preview'&&preview.summary.kinds?.posts?.new>0&&<div className="transfer-author"><Label htmlFor="transfer-author">Yeni haberlerin yazarı</Label><select id="transfer-author" value={author} onChange={e=>setAuthor(e.target.value)}><option value="">Yazar seçin</option>{authors.map(a=><option key={a.id} value={a.id}>{a.display_name}</option>)}</select></div>}
   </div><DialogFooter><DialogClose render={<Button variant="outline"/>}>Kapat</DialogClose>{preview?.status==='preview'&&<Button disabled={preview.summary.kinds?.posts?.new>0&&!author||busy||!preview.summary.new} onClick={async()=>{const current=preview;await perform({action:'import',id:current.id,version:current.version,authorId:Number(author),confirm:true});setPreview(null);}}>Onayla ve taslak olarak aktar</Button>}</DialogFooter>
  </DialogContent></Dialog>
 </div>;
}
