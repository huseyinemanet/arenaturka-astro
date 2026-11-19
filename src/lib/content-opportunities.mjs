import {createHash} from 'node:crypto';
export const OPPORTUNITY_TYPES={ctr:'Düşük CTR',ranking:'Sıralama fırsatı',decline:'Trafik düşüşü',refresh:'Güncellik kontrolü',rising:'Yükselen sorgu'};
const fmt=n=>new Intl.NumberFormat('tr-TR',{maximumFractionDigits:1}).format(n);
export const canonicalPost=slug=>'https://arenaturka.com/'+encodeURIComponent(slug);
const siteOrigin=new URL(canonicalPost('')).origin;

export function matchOpportunityPages(rows,canonicalUrls,redirect){
 const pages=new Map();
 let matched=0,redirected=0;
 for(const row of rows){
  const source=row.keys[0];
  let canonical=source;
  if(!canonicalUrls.has(source)){
   let url;
   try{url=new URL(source);}catch{continue;}
   if(url.origin!==siteOrigin||url.username||url.password)continue;
   canonical=null;
   for(let hop=0;hop<8;hop++){
    const target=redirect(url);
    if(!target)break;
    const next=new URL(target,url);
    if(next.origin!==siteOrigin||next.username||next.password||next.href===url.href)break;
    url=next;
    if(canonicalUrls.has(url.origin+url.pathname)){
     canonical=url.origin+url.pathname;
     break;
    }
   }
   if(!canonical)continue;
   redirected++;
  }
  matched++;
  const existing=pages.get(canonical);
  if(!existing){
   pages.set(canonical,{...row,keys:[canonical]});
   continue;
  }
  const impressions=existing.impressions+row.impressions;
  const clicks=existing.clicks+row.clicks;
  const position=impressions?(existing.position*existing.impressions+row.position*row.impressions)/impressions:0;
  pages.set(canonical,{keys:[canonical],clicks,impressions,ctr:impressions?clicks/impressions:0,position});
 }
 return {rows:[...pages.values()],matched,redirected};
}
const keyFor=(type,id)=>createHash('sha256').update(type+':'+id).digest('hex');
export function detectOpportunities(report,posts,now=Date.now()){
 const previous=new Map(report.previous_page.map(r=>[r.keys[0],r]));
 const current=new Map(report.current_page.map(r=>[r.keys[0],r]));
 const opportunities=[];
 function add(type,id,title,post,row,before,reason,action,impact,effort){
  const confidence=Math.min(90,Math.round(40+Math.log10(Math.max(1,row.impressions))*12));
  impact=Math.min(100,Math.max(0,Math.round(impact)));
  const score=Math.round(impact*.5+confidence*.3+(100-effort)*.2);
  opportunities.push({key:keyFor(type,id),type,title,postId:post?.id||null,url:post?canonicalPost(post.slug):null,current:row,previous:before||null,reason,action,score,impact,confidence,effort});
 }
 for(const post of posts){
  const row=current.get(canonicalPost(post.slug));if(!row||row.impressions<1)continue;
  const before=previous.get(canonicalPost(post.slug));
  // Heuristics, not a universal expected CTR curve or a traffic forecast.
  if(row.impressions>=500&&row.position>=1&&row.position<=15&&row.ctr<.02)add('ctr',post.id,post.title,post,row,before,`${fmt(row.impressions)} gösterim, %${fmt(row.ctr*100)} CTR ve ${fmt(row.position)} ortalama konum. En az 500 gösterim ve %2 altı CTR eşiğini karşılıyor. Arama niyeti ve sonuç sayfası düzeni de CTR’ı etkileyebilir.`,'Başlığı ve kısa açıklamayı gözden geçir',50+Math.log10(row.impressions)*8,25);
  if(row.impressions>=100&&row.position>=4&&row.position<=15)add('ranking',post.id,post.title,post,row,before,`${fmt(row.position)} ortalama konum ve ${fmt(row.impressions)} gösterim. En az 100 gösterim ve 4–15 konum aralığında. Ortalama konum her sorgunun sırası değildir.`,'İçeriği güçlendir ve ilgili haberlerden bağlantı ver',50+Math.log10(row.impressions)*7,45);
  if(before?.clicks>=20&&row.clicks<=before.clicks*.75&&before.clicks-row.clicks>=10)add('decline',post.id,post.title,post,row,before,`Tıklamalar önceki 28 güne göre %${fmt((1-row.clicks/before.clicks)*100)} azaldı (${fmt(before.clicks)} → ${fmt(row.clicks)}). En az 20 önceki tıklama, %25 düşüş ve 10 kayıp tıklama eşiği. Haber döngüsü ve mevsimsellik de etkili olabilir.`,'Bilgileri ve arama talebini kontrol et',60+Math.min(40,(before.clicks-row.clicks)/5),35);
  const last=Math.max(Number(post.updated_at)||0,Number(post.created_at)||0);
  if(last>0&&now-last*1000>=180*86400000&&row.clicks>=10)add('refresh',post.id,post.title,post,row,before,`En az 180 gündür güncellenmedi ve son 28 günde ${fmt(row.clicks)} tıklama aldı. Eski yayın tarihi tek başına yanlış bilgi anlamına gelmez.`,'Tarihleri, sürümleri ve kaynakları doğrula',45+Math.min(40,row.clicks/5),30);
 }
 const queries=new Map(report.previous_query.map(r=>[r.keys[0],r]));
 for(const row of report.current_query){
  const before=queries.get(row.keys[0]);
  // Missing previous queries are unknown, never fabricated zero baselines.
  if(!before||before.impressions<20||row.impressions<100||row.impressions<before.impressions*1.5||row.impressions-before.impressions<50)continue;
  add('rising',row.keys[0],row.keys[0],null,row,before,`Gösterimler ${fmt(before.impressions)} → ${fmt(row.impressions)} (%${fmt((row.impressions/before.impressions-1)*100)} artış). En az 20 önceki gösterim, 100 güncel gösterim ve %50 artış. Bu sorgu için içerik bulunmadığı anlamına gelmez; önce mevcut haberleri karşılaştır.`,'Mevcut içerikleri incele ve içerik planla',55+Math.min(35,(row.impressions-before.impressions)/20),60);
 }
 return opportunities.sort((a,b)=>b.score-a.score||a.key.localeCompare(b.key)).slice(0,500);
}
