import {Fragment,useEffect,useState,useCallback} from 'react';
import {Button} from './ui/button';
import {NativeSelect} from './ui/native-select';
import {Input} from './ui/input';
import {ButtonGroup} from './ui/button-group';
import {DropdownMenu,DropdownMenuTrigger,DropdownMenuContent,DropdownMenuItem} from './ui/dropdown-menu';
import {Table,TableHeader,TableBody,TableRow,TableHead,TableCell} from './ui/table';
import {Empty,EmptyHeader,EmptyMedia,EmptyTitle,EmptyDescription} from './ui/empty';
import {IconDotsOutline12} from 'nucleo-ui-outline-12/components/IconDotsOutline12';
import {IconChartActivityOutline12} from 'nucleo-ui-outline-12/components/IconChartActivityOutline12';
import {IconClockOutline12} from 'nucleo-ui-outline-12/components/IconClockOutline12';
import {IconPenWritingOutline12} from 'nucleo-ui-outline-12/components/IconPenWritingOutline12';
import {IconArrowUpRightOutline12} from 'nucleo-ui-outline-12/components/IconArrowUpRightOutline12';
import {IconCheckOutline12} from 'nucleo-ui-outline-12/components/IconCheckOutline12';
import {IconMagnifierOutline12} from 'nucleo-ui-outline-12/components/IconMagnifierOutline12';
import {IconRefreshClockwiseOutline12} from 'nucleo-ui-outline-12/components/IconRefreshClockwiseOutline12';
import {NUCLEO_STROKE_WIDTH} from '../lib/nucleo-manifest.mjs';
const types:Record<string,string>={ctr:'Düşük CTR',ranking:'Sıralama fırsatı',decline:'Trafik düşüşü',refresh:'Güncellik kontrolü',rising:'Yükselen sorgu'};
const states:Record<string,string>={open:'Açık',reviewed:'İncelendi',ignored:'Yok sayıldı',planned:'Planlandı'};
const fmt=(n:number)=>new Intl.NumberFormat('tr-TR',{maximumFractionDigits:1}).format(n);
const date=(v:string)=>new Date(v+'T12:00:00Z').toLocaleDateString('tr-TR');
type Metric={clicks:number;impressions:number;ctr:number;position:number;keys:string[]};
type Item={key:string;type:string;title:string;postId:number|null;reason:string;action:string;score:number;impact:number;confidence:number;effort:number;current:Metric;previous:Metric|null;state:string;version:number};
type Report={items:Item[];current:{startDate:string;endDate:string}|null;previous:{startDate:string;endDate:string}|null;updatedAt:number;error:string;collecting:boolean;queued:boolean;workerOnline:boolean;limited:string[];counts:{pages:number;queries:number;matched:number}|null};
const demoItems:Item[]=[
 ['ctr','GTA 6 çıkış tarihi ve son gelişmeler',28400,341,5.4,85,'Başlığı ve kısa açıklamayı gözden geçir',1],
 ['ranking','Red Dead Redemption 2 hazine rehberi',8200,120,11.2,78,'İçeriği genişlet ve ilgili haberlerden bağlantı ver',2],
 ['decline',"2026’nın en iyi ücretsiz PC oyunları",4400,68,8.1,72,'Bilgileri ve arama talebini kontrol et',3],
 ['refresh','Minecraft başlangıç rehberi',2100,84,6.3,68,'Sürümleri, tarihleri ve kaynakları doğrula',4],
 ['rising','RDR2 altın külçeleri nerede bulunur?',1600,42,9.2,65,'Mevcut içerikleri incele ve içerik planla',null],
].map(([type,title,impressions,clicks,position,score,action,postId],index)=>({key:'demo-'+index,type:String(type),title:String(title),postId:postId as number|null,current:{keys:[],impressions:Number(impressions),clicks:Number(clicks),position:Number(position),ctr:Number(clicks)/Number(impressions)},previous:null,score:Number(score),impact:80,confidence:70,effort:30,reason:'Bu kart arayüzü denemek için hazırlanmış örnek veridir. Gerçek Search Console bulgusu değildir.',action:String(action),state:'open',version:0}));
const errors:Record<string,string>={setup:'Google servis hesabı yapılandırılmamış.',access:'Search Console API ve mülk izinlerini kontrol edin.',quota:'Google istek kotası doldu. Daha sonra tekrar deneyin.',busy:'Google rapor servisi meşgul.',unavailable:'Google verileri alınamadı. Son başarılı rapor korunuyor.'};
async function api(url:string,options:RequestInit={}){const r=await fetch(url,options);const data=await r.json();if(!r.ok)throw Error(r.status===401?'Yönetici oturumunu yenileyin.':r.status===409?'Bu fırsat başka bir oturumda değişti. Liste yenilendi; yeni durumu kontrol edin.':errors[data.code]||'İşlem tamamlanamadı. Yeniden deneyin.');return data;}
const iconProps={width:16,height:16,strokeWidth:NUCLEO_STROKE_WIDTH,'aria-hidden':true as const,'data-icon-family':'ui-outline-12'};
function SearchIcon(){return <IconMagnifierOutline12 {...iconProps} data-nucleo="search"/>;}
function Evidence({item,demo}:{item:Item;demo:boolean}){
 return <div className="seo-evidence">
  <p>{item.reason}</p>
  <dl className="seo-evidence-values">{[['Tahmini etki',item.impact],['Veri desteği',item.confidence],['Uygulama zorluğu',item.effort]].map(([label,n])=><div key={label}><dt>{label}</dt><dd>{n}/100</dd></div>)}</dl>
  <p className="small muted">{demo?'Örnek puan; gerçek hesaplama değildir. ':''}Puan = etki × %50 + veri desteği × %30 + (100 − zorluk) × %20. Kural tabanlı önceliklendirmedir; trafik artışı veya istatistiksel güven garantisi değildir.</p>
 </div>;
}
export default function ContentOpportunities({csrf,postId}:{csrf:string;postId?:number}){
 const [demo,setDemo]=useState(false),[examples,setExamples]=useState(demoItems);
 const [report,setReport]=useState<Report|null>(null),[error,setError]=useState(''),[notice,setNotice]=useState(''),[busy,setBusy]=useState(false);
 const [type,setType]=useState('all'),[state,setState]=useState('open'),[query,setQuery]=useState(''),[search,setSearch]=useState(''),[limit,setLimit]=useState(20),[expanded,setExpanded]=useState<string|null>(null);
 const [article,setArticle]=useState<{total:Metric|null;previousTotal:Metric|null;queries:Metric[];current:{startDate:string;endDate:string}}|null>(null);
 const load=useCallback(async()=>{setReport(await api('/api/content-opportunities'));},[]);
 useEffect(()=>{
  let disposed=false;const controller=new AbortController();
  api('/api/content-opportunities',{signal:controller.signal}).then(d=>{if(!disposed)setReport(d);}).catch(e=>{if(!disposed)setError(e.message);});
  if(postId)api('/api/content-opportunities?post='+postId,{signal:controller.signal}).then(d=>{if(!disposed)setArticle(d);}).catch(e=>{if(!disposed)setError(e.message);});
  return()=>{disposed=true;controller.abort();};
 },[postId]);
 useEffect(()=>{if(!report?.workerOnline||(!report.queued&&!report.collecting))return;const timer=setTimeout(()=>{void load().catch(e=>setError(e.message));},5000);return()=>clearTimeout(timer);},[report,load]);
 async function mutate(input:object){
  if(demo&&'key' in input&&'state' in input){setExamples(rows=>rows.map(i=>i.key===input.key?{...i,state:String(input.state)}:i));setNotice('Demo durumu değiştirildi; gerçek kayıtlara yazılmadı.');return;}
  setBusy(true);setError('');setNotice('');
  try{
   const result=await api('/api/content-opportunities',{method:'POST',headers:{'Content-Type':'application/json','X-CSRF-Token':csrf},body:JSON.stringify(input)});
   setNotice('action' in input?(result.queued?'Veri toplama sıraya alındı.':'Son deneme üzerinden 15 dakika geçmedi veya toplama devam ediyor.'):'Fırsat durumu kaydedildi.');await load();
  }catch(e){setError((e as Error).message);await load().catch(()=>{});}finally{setBusy(false);}
 }
 const items=(demo?examples:report?.items||[]).filter(i=>!postId||i.postId===postId),open=items.filter(i=>i.state==='open');
 const filtered=items.filter(i=>(type==='all'||i.type===type)&&(state==='all'||i.state===state)&&i.title.toLocaleLowerCase('tr-TR').includes(search.toLocaleLowerCase('tr-TR')));
 const stateMenu=(item:Item)=><DropdownMenu><DropdownMenuTrigger disabled={busy} aria-label={'Fırsat işlemleri: '+item.title} render={<Button type="button" variant="outline" size="icon-sm"/>}><IconDotsOutline12 {...iconProps} data-nucleo="dots"/></DropdownMenuTrigger><DropdownMenuContent align="end" className="min-w-56">{Object.entries(states).map(([key,label])=><DropdownMenuItem key={key} disabled={item.state===key} onClick={()=>void mutate({key:item.key,version:item.version,state:key})}><IconCheckOutline12 {...iconProps} data-nucleo="check"/>{label==='Açık'?'Yeniden aç':label==='İncelendi'?'İncelendi olarak işaretle':label==='Yok sayıldı'?'Yok say':'Planlandı olarak işaretle'}</DropdownMenuItem>)}</DropdownMenuContent></DropdownMenu>;
 if(postId)return <div className="seo-editor">
  {error&&<p role="alert" className="small muted">{error}</p>}{notice&&<p role="status" className="small muted">{notice}</p>}
  {article?<><p className="small muted">{date(article.current.startDate)} – {date(article.current.endDate)}</p>
   {article.total&&article.total.impressions>0?<><dl className="seo-editor-metrics">{[['Tıklama',fmt(article.total.clicks)],['Gösterim',fmt(article.total.impressions)],['CTR','%'+fmt(article.total.ctr*100)],['Konum',fmt(article.total.position)]].map(([k,v])=><div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl><p className="small muted">{article.previousTotal?.clicks?`Önceki döneme göre tıklama: %${fmt((article.total.clicks/article.previousTotal.clicks-1)*100)}`:'Önceki dönemle değişim hesaplanamadı.'}</p></>:<p className="small muted">{article.total?'Bu dönemde Google’da henüz gösterim yok.':'Google bu haber için veri döndürmedi. Bu, sıfır trafik anlamına gelmez.'}</p>}
   {article.queries.length>0&&<details className="seo-editor-queries"><summary>Arama sorguları</summary><ul>{article.queries.map(r=><li key={r.keys[0]}>{r.keys[0]} <span className="muted">· {fmt(r.impressions)} gösterim</span></li>)}</ul>{!article.queries.length&&<p className="small muted">Paylaşılan sorgu bulunamadı.</p>}<p className="small muted">Dönen en fazla 100 sorgudan gösterime göre ilk 5. İçerikle ilişkilerini inceleyerek alt başlıkları geliştirebilirsin.</p></details>}
  </>:!error&&<p className="small muted" role="status">Google performansı yükleniyor…</p>}
  {items.map(item=><div className="seo-editor-item" key={item.key}><span className="admin-badge">{types[item.type]}</span><p>{item.action}</p><details><summary>Neden bu fırsat?</summary><Evidence item={item} demo={false}/></details><div className="seo-editor-actions"><span className="small muted">{states[item.state]}</span>{stateMenu(item)}</div></div>)}
  <Button type="button" asChild variant="outline" size="sm"><a href="/admin/icerik-firsatlari" target="_blank" rel="noopener">İçerik fırsatlarını incele</a></Button>
 </div>;
 const summaries=[
  {label:'Açık fırsat',value:open.length,note:'İncelemeni bekliyor',Icon:IconChartActivityOutline12,icon:'activity'},
  {label:'Yüksek öncelik',value:open.filter(i=>i.score>=75).length,note:'75 ve üzeri fırsat puanı',Icon:IconClockOutline12,icon:'clock'},
  {label:'Geliştirilebilir',value:new Set(open.filter(i=>i.postId).map(i=>i.postId)).size,note:'Mevcut haberler',Icon:IconPenWritingOutline12,icon:'write'},
  {label:'Yükselen sorgu',value:open.filter(i=>i.type==='rising').length,note:'İncelenecek içerik fikirleri',Icon:IconArrowUpRightOutline12,icon:'arrow'},
 ];
 return <div className="seo-opportunities">
  <div className="page-heading"><div><h1>İçerik fırsatları<span className="accent">.</span></h1><p className="muted">Haberlerini geliştir, yeni içerik fırsatlarını keşfet.</p></div><Button type="button" variant="outline" disabled={demo||busy||report?.collecting||report?.queued} onClick={()=>void mutate({action:'refresh'})}><IconRefreshClockwiseOutline12 {...iconProps} data-nucleo="refresh"/>Verileri güncelle</Button></div>
  {error&&<p role="alert" className="seo-notice">{error}</p>}{notice&&<p role="status" className="seo-notice">{notice}</p>}
  {demo&&<p role="status" className="seo-notice"><span className="admin-badge status-warning">Demo</span> Örnek verilerle önizleme. Google verileri değildir; değişiklikler kaydedilmez.</p>}
  <section className="stat-grid" aria-label="Fırsat özeti">{summaries.map(({label,value,note,Icon,icon})=><div className="stat-card" key={label}><div className="stat-top"><span>{label}</span><Icon {...iconProps} data-nucleo={icon}/></div><strong className="stat-value">{report?value:'…'}</strong><span className="stat-note">{note}</span></div>)}</section>
  <section className="panel seo-list-panel" aria-label="İçerik fırsatları listesi">
   <div className="table-toolbar"><nav className="tabs" aria-label="Fırsat durumu">{[['open','Açık'],['planned','Planlanan'],['reviewed','İncelenen'],['ignored','Yok sayılan'],['all','Tümü']].map(([key,label])=><a href={'?durum='+key} className={'tab'+(state===key?' selected':'')} aria-pressed={state===key} key={key} onClick={e=>{e.preventDefault();setState(key);setLimit(20);}}>{label}<span className="admin-badge admin-count">{items.filter(i=>key==='all'||i.state===key).length}</span></a>)}</nav></div>
   <form className="filterbar filterbar--filters" role="search" aria-label="Fırsatları filtrele" onSubmit={e=>{e.preventDefault();setSearch(query);setLimit(20);}}><div className="search-field"><SearchIcon/><Input className="pl-9" type="search" aria-label="Başlık veya sorgu ara" placeholder="Başlık veya sorguda ara..." value={query} onChange={e=>setQuery(e.target.value)}/></div><NativeSelect className="w-full" aria-label="Fırsat türü" value={type} onChange={e=>{setType(e.target.value);setLimit(20);}}><option value="all">Tüm fırsat türleri</option>{Object.entries(types).map(([key,label])=><option key={key} value={key}>{label}</option>)}</NativeSelect><Button type="submit" variant="outline">Filtrele</Button></form>
   <div className="seo-data-caption"><span>{demo?'Örnek veriler · Son 28 gün':report?.current?`${date(report.current.startDate)} – ${date(report.current.endDate)} · Google arama performansı`:'Google arama performansı hazırlanıyor…'}</span><span>{filtered.length} fırsat</span></div>
   {filtered.length>0?<Table className="seo-table"><TableHeader><TableRow><TableHead>İÇERİK / SORGU</TableHead><TableHead>FIRSAT</TableHead><TableHead>PERFORMANS</TableHead><TableHead>ÖNCELİK</TableHead><TableHead><span className="sr-only">İşlem</span></TableHead></TableRow></TableHeader><TableBody>{filtered.slice(0,limit).map(item=><Fragment key={item.key}>
    <TableRow><TableCell className="seo-title-cell"><div className="seo-title">{item.postId&&!demo?<a href={'/admin/duzenle/'+item.postId}>{item.title}</a>:<span>{item.title}</span>}<small>{item.action}</small></div></TableCell><TableCell><span className="admin-badge subtle-pill">{types[item.type]}</span>{item.state!=='open'&&<small className="seo-cell-note">{states[item.state]}</small>}</TableCell><TableCell className="seo-performance"><span>{fmt(item.current.impressions)} gösterim</span><small>{fmt(item.current.clicks)} tıklama · %{fmt(item.current.ctr*100)} CTR</small><small>Konum {fmt(item.current.position)}</small></TableCell><TableCell><span className={'admin-badge '+(item.score>=75?'status-warning':'')}>{item.score>=75?'Yüksek':item.score>=55?'Orta':'Düşük'}</span><small className="seo-cell-note">{item.score} / 100</small></TableCell><TableCell><ButtonGroup><Button type="button" variant="outline" size="sm" aria-expanded={expanded===item.key} aria-controls={'seo-detail-'+item.key} onClick={()=>setExpanded(v=>v===item.key?null:item.key)}>İncele</Button>{stateMenu(item)}</ButtonGroup></TableCell></TableRow>
    {expanded===item.key&&<TableRow className="seo-detail-row" id={'seo-detail-'+item.key}><TableCell colSpan={5}><h3 className="admin-section-title">Neden bu fırsat?</h3><Evidence item={item} demo={demo}/>{!demo&&<Button asChild variant="outline" size="sm"><a href={item.postId?'/admin/duzenle/'+item.postId:'/admin/haberler?q='+encodeURIComponent(item.title)}>{item.postId?'Haberi düzenle':'Mevcut haberleri ara'}</a></Button>}</TableCell></TableRow>}
   </Fragment>)}</TableBody></Table>:<Empty className="site-empty"><EmptyHeader><EmptyMedia variant="icon"><SearchIcon/></EmptyMedia><EmptyTitle>{!report?'Fırsatlar yükleniyor':search||type!=='all'||state!=='open'?'Fırsat bulunamadı':'Henüz içerik fırsatı yok'}</EmptyTitle><EmptyDescription>{!report?'Google raporu hazırlanıyor.':search||type!=='all'||state!=='open'?'Aramanı veya filtreleri değiştirerek tekrar dene.':'Veri eşikleri karşılandığında geliştirebileceğin haberler burada listelenecek.'}</EmptyDescription></EmptyHeader></Empty>}
   {filtered.length>limit&&<div className="seo-list-footer"><span className="small muted">{limit} / {filtered.length} fırsat</span><Button variant="outline" size="sm" onClick={()=>setLimit(n=>n+20)}>Daha fazla göster</Button></div>}
  </section>
  <div className="seo-source-line"><span className="small muted">{demo?'Demo görünümü':report?.updatedAt?'Son toplama: '+new Date(report.updatedAt).toLocaleString('tr-TR',{timeZone:'Europe/Istanbul'}):'Henüz veri toplanmadı'}</span><Button type="button" variant="ghost" size="sm" aria-pressed={demo} onClick={()=>{setDemo(v=>!v);setNotice('');setState('open');setType('all');setQuery('');setSearch('');setExpanded(null);}}>{demo?'Gerçek verilere dön':'Örnek ekranı göster'}</Button></div>
  {!demo&&report&&(!report.workerOnline||report.error||report.queued||report.collecting||Date.now()-report.updatedAt>2*86400000)&&<p role="status" className="seo-notice">{report.error?errors[report.error]+' ':''}{!report.workerOnline?'Otomatik veri toplama süreci şu anda çevrimdışı.':report.collecting?'Google verileri toplanıyor.':report.queued?'Veri toplama sırada.':report.updatedAt?'Son başarılı rapor iki günden eski.':'İlk rapor bekleniyor.'}</p>}
  <details className="admin-disclosure seo-method"><summary><SearchIcon/><span>Veri kapsamı ve fırsat puanı</span></summary><div>
   <p>Son 28 gün, önceki 28 günle karşılaştırılır. Günlük toplama kesinleşmiş verileri kullanır; dönem Pasifik saatine göre üç gün önce biter. Manuel toplama en erken 15 dakika sonra yinelenebilir.</p>
   {report?.current&&<p>Önceki dönem: {date(report.previous!.startDate)} – {date(report.previous!.endDate)}.</p>}
   {report?.counts&&<p>{fmt(report.counts.pages)} sayfa ve {fmt(report.counts.queries)} sorgu alındı. {fmt(report.counts.matched)} sayfa güncel haber adresleriyle eşleşti.{report.limited.length>0?' En az bir rapor satır sınırına ulaştı.':''}</p>}
   <p>Her dönem için en fazla 5.000 sayfa ve 5.000 sorgu okunur. Dönmeyen satırlar sıfır sayılmaz. Eski adreslerin verileri birleştirilmez. En yüksek puanlı 500 fırsat gösterilir. Bulgular eksiksiz bir anahtar kelime envanteri değildir.</p>
   <p>Planlandı, editoryal kuyruk durumudur; haber oluşturmaz veya yayımlamaz. Kararlar bir yıl saklanır. GA4 etkileşimleri ve yapay zeka önerileri ilk sürümün puanına dahil değildir.</p>
   <a className="text-link" href="https://developers.google.com/webmaster-tools/v1/searchanalytics/query" target="_blank" rel="noopener">Google Search Analytics veri kapsamı</a>
  </div></details>
 </div>;
}
