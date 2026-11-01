import {mountSearchMetricHeading} from '../components/SearchMetricHeading';
import {relativeTime} from './relative-time.mjs';
import flagNames from './analytics-flags.json';
import {mountTrafficChart,chartDate} from './analytics-chart';
type Row={dimensions:string[];values:number[]};
type Report={period:string;timeZone:string;summary:Record<string,number>;totals:number[];engagement:{rate:number;averageSeconds:number|null};returningUsers:number;readingDepth:{perUser:number;perSession:number};articleSourcesLimited:boolean;trend:Row[];channels:Row[];sources:Row[];countries:Row[];cities:Row[];devices:Row[];articles:{title:string;url:string;views:number;sources:Row[];thumbnail?:string|null}[];thresholded:boolean;pagesTruncated:boolean;updatedAt:string};
const root=document.querySelector<HTMLElement>('#analytics-report');
if(root){
 const state=document.querySelector<HTMLElement>('#analytics-state')!,notice=document.querySelector<HTMLElement>('#analytics-notice')!;
 const live=document.querySelector<HTMLElement>('#analytics-live-value')!,liveState=document.querySelector<HTMLElement>('#analytics-live-state')!;
 const select=document.querySelector<HTMLSelectElement>('#analytics-period')!,retry=document.querySelector<HTMLButtonElement>('#analytics-retry')!;
 const fmt=(n:number)=>new Intl.NumberFormat('tr-TR').format(n);
 const percent=(n:number,total:number)=>new Intl.NumberFormat('tr-TR',{style:'percent',maximumFractionDigits:1}).format(total?n/total:0);
 const labels:Record<string,string>={today:'Bugün',yesterday:'Dün','7d':'Son 7 gün','30d':'Son 30 gün'};
 const el=(tag:string,text='',cls='')=>{const node=document.createElement(tag);node.textContent=text;if(cls)node.className=cls;return node;};
 const icon=(name:string)=>(document.querySelector<HTMLTemplateElement>(`#analytics-icon-${name}`)||document.querySelector<HTMLTemplateElement>('#analytics-icon-grid'))!.content.cloneNode(true);
 const empty=(title='Henüz veri yok',description='Seçtiğin tarihler için henüz sonuç yok.')=>{const n=el('div','','analytics-empty');n.append(icon('chart-column'),el('strong',title),el('p',description));return n;};
 const metricDisposers:(()=>void)[]=[];
 const clearMetrics=()=>metricDisposers.splice(0).forEach(dispose=>dispose());
 const table=(headers:string[],rows:(string|HTMLElement)[][])=>{
  const wrap=el('div','','table-scroll'),t=el('table','','admin-table'),head=el('thead'),tr=el('tr');t.dataset.slot='table';wrap.dataset.slot='table-container';
  headers.forEach(h=>{const th=el('th');th.setAttribute('scope','col');const metricIcons:Record<string,string>={'Ziyaretçi':'users','Görüntüleme':'eye','Ziyaret':'activity'};if(metricIcons[h]){th.setAttribute('aria-label',h);metricDisposers.push(mountSearchMetricHeading(th,h,icon(metricIcons[h])));}else th.textContent=h;tr.append(th);});head.append(tr);t.append(head);
  const body=el('tbody');rows.forEach(cells=>{const row=el('tr');cells.forEach(cell=>{const td=el('td');td.append(cell);row.append(td);});body.append(row);});t.append(body);wrap.append(t);return wrap;
 };
 function panel(title:string,name:string,caption='',tag=''){
  const section=el('section','','panel analytics-panel'),heading=el('div','','analytics-panel-heading'),copy=el('div'),line=el('div','','analytics-panel-title');line.append(icon(name),el('h2',title));copy.append(line);if(caption)copy.append(el('p',caption,'analytics-panel-caption'));heading.append(copy);if(tag)heading.append(el('span',tag,'analytics-panel-tag'));section.append(heading);return section;
 }
 function rankList(rows:Row[],name:(r:Row)=>string,iconName:(r:Row)=>string,share=false){
  if(!rows.length||rows.every(r=>!r.values[0]))return empty();
  const list=el('div','','analytics-rank-list'),total=rows.reduce((n,r)=>n+r.values[0],0),max=Math.max(1,...rows.map(r=>r.values[0]));
  for(const r of rows){const line=el('div','','analytics-rank-row'),tile=el('span','','analytics-icon-tile'),copy=el('div'),track=el('div','','analytics-rank-track'),fill=el('div','','analytics-rank-fill'),value=el('div',fmt(r.values[0]),'analytics-rank-value');const country=iconName(r);if(country.startsWith('country:')){const slug=countryFlag(country.slice(8));if(slug){const flag=document.createElement('img');flag.src='/analytics-flags/'+slug+'.svg';flag.alt='';flag.width=24;flag.height=24;tile.append(flag);}else tile.append(icon('globe'));}else tile.append(icon(country));copy.append(el('div',name(r),'analytics-rank-name'));fill.style.width=`${r.values[0]/max*100}%`;track.append(fill);copy.append(track);if(share)value.append(el('small',percent(r.values[0],total)));line.append(tile,copy,value);list.append(line);}return list;
 }
 const countryFlag=(name:string)=>{const aliases:Record<string,string>={'Türkiye':'turkey','Czechia':'czechia','South Korea':'south-korea','United States':'united-states','Myanmar (Burma)':'myanmar'};const slug=aliases[name]||name.toLowerCase().replace(/ /g,'-');return flagNames.includes(slug)?slug:null;};
 function sourceCell(raw:string,label:string){
  const name=raw.toLowerCase(),matches=(brand:string)=>name===brand||name===brand+'.com'||name.endsWith('.'+brand+'.com');
  let brand=matches('google')?'google':matches('bing')?'bing':matches('yahoo')?'yahoo':matches('yandex')||name==='yandex.com.tr'?'yandex':matches('facebook')?'facebook':matches('instagram')?'instagram':matches('twitter')||matches('x')?'twitter':'';
  const names:Record<string,string>={google:'Google',bing:'Bing',yahoo:'Yahoo',yandex:'Yandex',facebook:'Facebook',instagram:'Instagram',twitter:'X'};
  const cell=el('div','','analytics-source-cell'),tile=el('span','','analytics-source-logo'),copy=el('span','','analytics-source-copy');
  if(['bing','yahoo','yandex'].includes(brand)){const img=document.createElement('img');img.src='/analytics-brands/'+brand+'.ico';img.alt='';img.width=20;img.height=20;tile.append(img);}else tile.append(icon(brand||(name==='(direct)'?'home':'globe')));
  copy.append(el('span',names[brand]||label));if(brand&&name!==brand&&name!==brand+'.com')copy.append(el('small',raw));cell.append(tile,copy);return cell;
 }
 function dailyTable(rows:Row[]){
  const maximum=Math.max(1,...rows.map(r=>r.values[0]));
  const weekday=new Intl.DateTimeFormat('tr-TR',{weekday:'long',timeZone:'UTC'});
  const result=table(['Tarih','Ziyaretçi','Görüntüleme'],rows.map(r=>{
   const raw=r.dimensions[0],date=el('div','','analytics-daily-date'),day=el('time',chartDate(raw)) as HTMLTimeElement;
   day.dateTime=`${raw.slice(0,4)}-${raw.slice(4,6)}-${raw.slice(6,8)}`;
   date.append(day,el('small',weekday.format(new Date(day.dateTime+'T12:00:00Z'))));
   const count=el('div','','analytics-daily-count'),track=el('span','','analytics-daily-track'),fill=el('span');
   track.setAttribute('aria-hidden','true');fill.style.width=`${r.values[0]/maximum*100}%`;track.append(fill);
   count.append(el('strong',fmt(r.values[0])),track);
   return [date,count,el('span',fmt(r.values[1]),'analytics-daily-views')];
  }));result.classList.add('analytics-daily-table');return result;
 }
 let disposeChart:(()=>void)|undefined;
 function render(d:Report){
  disposeChart?.();clearMetrics();root!.replaceChildren();
  const meta=document.querySelector<HTMLElement>('#analytics-meta')!,updated=el('time',relativeTime(d.updatedAt)) as HTMLTimeElement;updated.dateTime=d.updatedAt;updated.dataset.relativeTime='';updated.title=new Intl.DateTimeFormat('tr-TR',{timeZone:d.timeZone||'UTC',dateStyle:'long',timeStyle:'medium'}).format(new Date(d.updatedAt))+' · '+(d.timeZone||'UTC');meta.replaceChildren(icon('clock'),document.createTextNode('Son güncelleme: '),updated);
  for(const [i,v] of [d.totals[0],d.totals[2],d.totals[1],d.returningUsers].entries()){document.querySelector(`[data-metric-value="${i}"]`)!.textContent=fmt(v);document.querySelector(`[data-metric-note="${i}"]`)!.textContent=`${labels[d.period]} · ${['aktif kullanıcı','toplam görüntüleme','ilk kez gelen','yeniden gelen'][i]}`;}
  document.querySelector('[data-metric-value="4"]')!.textContent=percent(d.engagement.rate,1);
  const seconds=d.engagement.averageSeconds===null?null:Math.round(d.engagement.averageSeconds);
  document.querySelector('[data-metric-value="5"]')!.textContent=seconds===null?'—':seconds<60?`${seconds} sn`:`${Math.floor(seconds/60)} dk ${seconds%60} sn`;
  for(const [i,value] of [d.readingDepth.perUser,d.readingDepth.perSession].entries())document.querySelector(`[data-metric-value="${i+6}"]`)!.textContent=new Intl.NumberFormat('tr-TR',{maximumFractionDigits:2}).format(value);
  const periods=el('div','','analytics-periods');periods.setAttribute('aria-label','Dönemlere göre aktif ziyaretçi');for(const [key,name] of Object.entries(labels)){const item=el('div','','analytics-period'+(d.period===key?' is-selected':''));item.append(el('span',name),el('strong',fmt(d.summary[key])));item.title='Aktif ziyaretçi';periods.append(item);}root!.append(periods);
  const chartGrid=el('div','','analytics-chart-grid'),chart=el('section','','panel analytics-panel');chartGrid.append(chart);
  const deviceNames:Record<string,string>={desktop:'Bilgisayar',mobile:'Mobil',tablet:'Tablet'},deviceIcons:Record<string,string>={desktop:'laptop',mobile:'mobile',tablet:'tablet'};
  const devices=panel('Cihazlar','laptop','Hangi cihazlar kullanılıyor?');const total=d.devices.reduce((sum,r)=>sum+r.values[0],0),colors=['var(--primary)','color-mix(in srgb,var(--primary) 50%,var(--background))','var(--muted-foreground)'];
  if(total){const top=d.devices[0],summary=el('div','','analytics-device-summary'),tile=el('div','','analytics-icon-tile');tile.append(icon(deviceIcons[top.dimensions[0]]||'grid'));summary.append(tile,el('strong',percent(top.values[0],total)),el('span',`${deviceNames[top.dimensions[0]]||top.dimensions[0]} en çok kullanılan cihaz`));devices.append(summary);const bar=el('div','','analytics-device-bar');bar.setAttribute('aria-hidden','true');const legend=el('div','','analytics-device-legend');d.devices.forEach((r,i)=>{const segment=el('span');segment.style.width=`${r.values[0]/total*100}%`;segment.style.background=colors[i%colors.length];bar.append(segment);const row=el('div','','analytics-device-row');row.append(icon(deviceIcons[r.dimensions[0]]||'grid'),el('span',deviceNames[r.dimensions[0]]||r.dimensions[0]),el('strong',fmt(r.values[0])),el('small',percent(r.values[0],total)));legend.append(row);});devices.append(bar,legend);}else devices.append(empty());
  devices.classList.add('analytics-devices');const deviceBody=el('div','','analytics-device-body');while(devices.children.length>1)deviceBody.append(devices.children[1]);devices.append(deviceBody);root!.append(chartGrid);if(d.trend.length){disposeChart=mountTrafficChart(chart,d.trend,d.totals);const detail=el('details','','analytics-chart-data');const toggle=el('summary'),toggleIcon=el('span','','analytics-detail-icon'),toggleCopy=el('span','','analytics-detail-copy'),toggleCount=el('span',`${d.trend.length} gün`,'analytics-detail-count'),chevron=el('span','','analytics-detail-chevron');toggleIcon.append(icon('grid'));toggleCopy.append(el('span','Günlük sayılar'),el('small','Ziyaretçi ve görüntülemeleri tablo olarak gör'));chevron.setAttribute('aria-hidden','true');toggle.append(toggleIcon,toggleCopy,toggleCount,chevron);detail.append(toggle,dailyTable(d.trend));chart.append(detail);}else chart.append(empty('Trafik verisi yok'));
  const acquisition=el('div','','analytics-two-col'),channels=panel('Nasıl geldiler?','activity','Ziyaretlerin geldiği yollar','Ziyaret');
  const channelLabels:Record<string,string>={Direct:'Doğrudan','Organic Search':'Arama sonuçları',Referral:'Diğer sitelerdeki bağlantılar',Unassigned:'Kaynağı bilinmiyor','Organic Social':'Sosyal medya','Paid Search':'Ücretli arama','Paid Social':'Ücretli sosyal medya','Organic Shopping':'Organik alışveriş','Paid Shopping':'Ücretli alışveriş','Organic Video':'Organik video','Paid Video':'Ücretli video',Display:'Görüntülü reklam',Email:'E-posta',Affiliates:'Satış ortakları','Cross-network':'Ağlar arası','Paid Other':'Diğer ücretli trafik','Audio':'Sesli reklam','SMS':'SMS','Mobile Push Notifications':'Mobil anlık bildirimler','AI Assistant':'Yapay zeka asistanı','(not set)':'Belirtilmemiş'};
  const channelIcons:Record<string,string>={'Organic Search':'search',Direct:'home',Referral:'link','Organic Social':'chat'};
  const channelRows=[...d.channels];for(const name of Object.keys(channelIcons))if(!channelRows.some(r=>r.dimensions[0]===name))channelRows.push({dimensions:[name],values:[0]});
  channels.append(rankList(channelRows,r=>channelLabels[r.dimensions[0]]||r.dimensions[0],r=>channelIcons[r.dimensions[0]]||'globe',true),el('div','Bir kişi birden fazla ziyaret yapabilir. Yüzdeler listedeki ziyaretlerin payıdır.','analytics-panel-foot'));
  const sources=panel('Hangi sitelerden geldiler?','link','Ziyaretin kaynağı ve geliş yolu','İlk 20');
  const sourceLabel=(v:string)=>({'(direct)':'Doğrudan','(none)':'Doğrudan','(not set)':'Bilinmiyor',referral:'Başka siteden',organic:'Arama sonucu',cpc:'Ücretli reklam',email:'E-posta',social:'Sosyal medya'} as Record<string,string>)[v]||v;
  if(d.sources.length){const rows=d.sources.map(r=>[sourceCell(r.dimensions[0],sourceLabel(r.dimensions[0])),el('span',sourceLabel(r.dimensions[1]),'analytics-medium'),fmt(r.values[0])]);const t=table(['Kaynak','Geliş yolu','Ziyaret'],rows);t.classList.add('analytics-sources-table');sources.append(t);}else sources.append(empty());acquisition.append(channels,sources);root!.append(acquisition);
  const lower=el('div','','analytics-two-col'),news=panel('En çok okunanlar','news','En fazla açılan haberler','İlk 5');
  news.classList.add('analytics-news');
  if(d.articles.length)news.append(table(['Haber','Görüntüleme'],d.articles.map((a,i)=>{const cell=el('div','','analytics-article-name'),copy=el('div','','analytics-article-copy'),link=el('a',a.title) as HTMLAnchorElement;link.href=a.url;copy.append(link);const thumb=el('span','','analytics-article-thumb');if(a.thumbnail){const img=document.createElement('img');img.src=a.thumbnail;img.alt='';img.width=55;img.height=43;img.loading='lazy';img.decoding='async';img.addEventListener('error',()=>img.replaceWith(icon('news')),{once:true});thumb.append(img);}else thumb.append(icon('news'));thumb.append(el('span',String(i+1).padStart(2,'0'),'analytics-article-rank'));cell.append(thumb,copy);return [cell,el('span',fmt(a.views),'analytics-article-views')];})));else news.append(empty('Henüz haber verisi yok','Yayınlanmış haberler okundukça sıralama burada oluşacak.'));
  const geo=panel('Okurlar nerede?','globe','Ülke ve şehirlere göre kişi sayısı','İlk 20'),geoButtons=el('div','','analytics-segment'),geoBody=el('div','','analytics-geo-list');geoButtons.setAttribute('role','group');geoButtons.setAttribute('aria-label','Konum dağılımı');const buttons:HTMLButtonElement[]=[];
  for(const [i,key] of (['countries','cities'] as const).entries()){const b=el('button',i===0?'Ülkeler':'Şehirler') as HTMLButtonElement;b.type='button';b.setAttribute('aria-pressed',String(i===0));b.addEventListener('click',()=>{buttons.forEach((v,j)=>v.setAttribute('aria-pressed',String(i===j)));geoBody.replaceChildren(rankList(d[key],r=>r.dimensions[0],r=>i===0?'country:'+r.dimensions[0]:'pin'));});buttons.push(b);geoButtons.append(b);}geo.querySelector('.analytics-panel-heading')!.append(geoButtons);geoBody.append(rankList(d.countries,r=>r.dimensions[0],r=>'country:'+r.dimensions[0]));geo.append(geoBody);lower.append(news,channels);const audience=el('div','','analytics-audience');audience.append(devices,geo);acquisition.classList.add('analytics-context-grid');acquisition.replaceChildren(sources,audience);root!.replaceChildren(periods,lower,chartGrid,acquisition);
  if(d.articles.length){
   const articleTraffic=panel('Haberlerin trafik kaynakları','news','En çok okunan 5 haber · görüntüleme payı');
   for(const article of d.articles){
    const detail=el('details','','analytics-article-sources'),summary=el('summary'),groups=new Map<string,number>();
    for(const row of article.sources){const channel=row.dimensions[1],group=['Organic Social','Paid Social'].includes(channel)?'Sosyal medya':channel==='Organic Search'?'Organik arama':channel==='Direct'?'Doğrudan':channel==='Referral'?'Yönlendirme':'Diğer';groups.set(group,(groups.get(group)||0)+row.values[0]);}
    const rows=['Organik arama','Doğrudan','Sosyal medya','Yönlendirme','Diğer'].map(name=>({dimensions:[name],values:[groups.get(name)||0]}));
    const total=rows.reduce((sum,row)=>sum+row.values[0],0),top=[...rows].sort((a,b)=>b.values[0]-a.values[0])[0];
    const thumb=el('span','','analytics-source-thumb');
    if(article.thumbnail){const img=document.createElement('img');img.src=article.thumbnail;img.alt='';img.loading='lazy';img.decoding='async';img.addEventListener('error',()=>img.replaceWith(icon('news')),{once:true});thumb.append(img);}else thumb.append(icon('news'));
    const copy=el('span','','analytics-source-story');copy.append(el('span',article.title,'analytics-source-title'),el('small',total?`${top.dimensions[0]} · ${percent(top.values[0],total)}`:'Henüz kaynak verisi yok'));
    const overview=el('span','','analytics-source-overview'),track=el('span','','analytics-source-stack');track.setAttribute('aria-hidden','true');
    const breakdown=el('div','','analytics-source-breakdown'),sourceIcons=['search','home','chat','link','globe'];
    rows.forEach((row,i)=>{const value=row.values[0],name=row.dimensions[0];if(value){const segment=el('span','','analytics-source-tone-'+i);segment.style.width=`${value/total*100}%`;track.append(segment);}
     const item=el('div','','analytics-source-stat'),label=el('span','','analytics-source-stat-label');label.append(icon(sourceIcons[i]),el('span',name));const count=el('strong',fmt(value));count.append(el('small',percent(value,total)));item.append(label,count);breakdown.append(item);
    });
    overview.append(el('span',`${fmt(total)} görüntüleme`),track);const chevron=el('span','','analytics-detail-chevron');chevron.setAttribute('aria-hidden','true');summary.append(thumb,copy,overview,chevron);detail.append(summary,breakdown);articleTraffic.append(detail);
   }
   articleTraffic.append(el('div','Kaynak, haberin okunduğu ziyaretin geliş yoludur. Sosyal medya ücretli ve organik trafiği içerir.','analytics-panel-foot'));
   if(d.articleSourcesLimited)articleTraffic.append(el('p','Google bazı kaynak verilerini göstermiyor; paylar görünen veriler üzerinden hesaplanır.','analytics-panel-foot'));
   lower.after(articleTraffic);
  }
  if(d.thresholded||d.pagesTruncated)root!.append(el('p','Google bazı bilgileri paylaşmadığı veya liste sınırına ulaşıldığı için tüm sonuçlar görünmeyebilir.','analytics-panel-foot'));
 }
 let generation=0,controller:AbortController|undefined,liveBusy=false,stopped=false,timer:ReturnType<typeof setTimeout>;
 const message=(data:{state?:string;code?:string},status:number)=>status===401?'Yönetici doğrulaması sona erdi. /admin/dogrula sayfasından yeniden doğrula.':data.state==='setup'?'Google Analytics bağlantısı henüz kurulmamış. Bağlantı ayarları için site yöneticisine başvur.':data.code==='access'?'Google Analytics verilerine erişilemiyor. Bağlantı iznini site yöneticisinin kontrol etmesi gerekiyor.':status===429?'Çok sık yenileme yapıldı. Bir dakika sonra tekrar dene.':'Rapor şu anda alınamıyor. Bir dakika sonra yeniden dene.';
 async function historical(){
  const current=++generation;controller?.abort();controller=new AbortController();disposeChart?.();clearMetrics();root!.replaceChildren(document.querySelector<HTMLTemplateElement>('#analytics-skeleton')!.content.cloneNode(true));root!.setAttribute('aria-busy','true');notice.hidden=false;notice.dataset.loading='true';state.textContent='Rapor yükleniyor…';retry.disabled=true;document.querySelector('.analytics-summary')?.setAttribute('aria-busy','true');document.querySelectorAll('[data-metric-value]').forEach(n=>{n.textContent='';n.classList.add('analytics-value-loading');});
  try{const response=await fetch(`/api/analytics/historical?period=${select.value}`,{signal:controller.signal});const d=await response.json();if(current!==generation)return;if(!response.ok){root!.replaceChildren(empty(d.state==='setup'?'Analytics bağlantısını kur':'Rapor yüklenemedi',message(d,response.status)));state.textContent=message(d,response.status);return;}render(d);notice.hidden=!d.totals.every((v:number)=>v===0);state.textContent=d.totals.every((v:number)=>v===0)?'Bu dönem için henüz trafik verisi yok.':`${labels[d.period]} raporu hazır.`;}
  catch(e){if(current===generation&&(e as Error).name!=='AbortError'){state.textContent='Bağlantı kurulamadı. Yeniden dene.';root!.replaceChildren(empty('Bağlantı kurulamadı','Yenile düğmesiyle tekrar deneyebilirsin.'));}}
  finally{if(current===generation){root!.setAttribute('aria-busy','false');document.querySelector('.analytics-summary')?.setAttribute('aria-busy','false');document.querySelectorAll('[data-metric-value]').forEach(n=>{n.classList.remove('analytics-value-loading');if(!n.textContent)n.textContent='—';});delete notice.dataset.loading;retry.disabled=false;}}
 }
 async function realtime(){
  if(liveBusy||stopped||document.hidden)return;liveBusy=true;
  try{const r=await fetch('/api/analytics/realtime',{signal:AbortSignal.timeout(15000)});const d=await r.json();if(stopped)return;if(r.ok){live.textContent=fmt(d.activeUsers);liveState.textContent='Güncel';}else{live.textContent='…';liveState.textContent=message(d,r.status);}}
  catch{if(!stopped){live.textContent='…';liveState.textContent='Canlı veri alınamadı. Yeniden denenecek.';}}
  finally{liveBusy=false;if(!stopped){clearTimeout(timer);timer=setTimeout(realtime,45000);}}
 }
 select.addEventListener('change',historical);retry.addEventListener('click',()=>{void historical();void realtime();});
 document.addEventListener('visibilitychange',()=>{if(!document.hidden)void realtime();});
 window.addEventListener('pagehide',()=>{stopped=true;controller?.abort();disposeChart?.();clearMetrics();clearTimeout(timer);});
 window.addEventListener('pageshow',event=>{if(event.persisted){stopped=false;void realtime();void historical();}});
 void historical();void realtime();
}

export {};
