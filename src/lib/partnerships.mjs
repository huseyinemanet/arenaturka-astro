import {createHash,createHmac,randomBytes} from 'node:crypto';
import {parseDocument} from 'htmlparser2';
import {findAll,getOuterHTML} from 'domutils';
import {all,one,run,setting} from './db.mjs';
import {SITE,slugify,searchable,plain} from './core.mjs';
import {withContentWrite} from './content-history.mjs';
export const services={article:'Sponsorlu içerik',visibility:'Sponsorlu içerik ve ek görünürlük',campaign:'Özel kampanya'};
export const statuses={new:'Yeni başvuru',needs_info:'Ek bilgi bekleniyor',rejected:'Reddedildi',offered:'Teklif hazır',accepted:'Teklif kabul edildi',paid:'Ödeme doğrulandı',refund_pending:'İade bekleniyor',refunded:'İade tamamlandı',cancelled:'İptal edildi',completed:'Tamamlandı'};
export const standardTerms='Makale yayın tarihinden itibaren en az 12 ay erişilebilir tutulur. Hukuki, telif veya güvenlik gerekçeleriyle kaldırılabilir; teslim edilmeyen hizmet için yeni tarih veya ilgili bedelin iadesi sunulur. Trafik, satış, indekslenme, arama sıralaması veya olumlu inceleme puanı garanti edilmez. İçerik sponsorlu olarak işaretlenir. Marka, metin ve görsellerin kullanım haklarından sorumludur. Çalışma başlamadan iptalde tam iade esas alınır. Sonrasında yalnız bu teklifte ayrıca bedeli belirtilmiş ve tamamlanmış iş kalemleri hesaba katılır. Kesintiyle eksilen tanıtım süresi telafi edilir; mümkün değilse ilgili bedel iade edilir. İadeler ödeme sağlayıcısının teyidinden sonra tamamlanmış sayılır.';
const hash=v=>createHash('sha256').update(v).digest('hex');
export const partnershipReady=()=>/^[a-f0-9]{64}$/.test(process.env.MEMBER_MAIL_QUEUE_KEY||'');
const sign=v=>createHmac('sha256',Buffer.from(process.env.MEMBER_MAIL_QUEUE_KEY||'','hex')).update('partnership:'+v).digest('hex');
export const salesEnabled=()=>setting('partnership_sales_enabled')==='1';
export const money=n=>new Intl.NumberFormat('tr-TR',{style:'currency',currency:'TRY'}).format(Number(n)/100);
export const escape=v=>String(v||'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export const quoteToken=id=>partnershipReady()?sign('quote:'+id):'';
export const quoteURL=q=>SITE+'/is-birligi/teklif/'+quoteToken(q.id);
export const offerEmail=(r,q)=>`${JSON.parse(r.payload).brand} iş birliği teklifiniz hazır.\n\nKapsamı, onaylı materyali, yayın tarihini ve ${money(q.total)} toplam bedeli aşağıdaki özel bağlantıdan inceleyip kabul edebilirsiniz:\n${quoteURL(q)}\n\nBu bağlantıyı yalnız yetkili kişilerle paylaşın. Kabul, tahsilat veya yayın yapıldığı anlamına gelmez. Ödeme bağlantısı kabulünüzden sonra iletilecektir.\n\nArenaTurka`;
export function safeURL(value,{payment=false}={}){
 try{const u=new URL(String(value).trim());if(u.protocol!=='https:'||u.username||u.password||u.port||u.hostname==='localhost'||/^(?:\d+\.|\[)/.test(u.hostname))return '';if(payment&&!['iyzi.link','iyzico.link','link.iyzico.com','www.iyzico.com','www.paytr.com','paytr.com'].includes(u.hostname))return '';return u.href.length<=2000?u.href:'';}catch{return '';}
}
export function validateApplication(input){
 const fields={service:30,brand:120,website:2000,date:10,flexible:1,brief:5000,material_url:2000,name:80,email:254,budget:120};const values={},errors={};
 for(const [k,max]of Object.entries(fields)){values[k]=String(input[k]||'').trim();if(values[k].length>max||/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(values[k]))errors[k]='Bu alan çok uzun veya geçersiz karakter içeriyor.';}
 if(!Object.hasOwn(services,values.service))errors.service='Bir hizmet seçin.';
 if(values.brand.length<2)errors.brand='Marka veya proje adını yazın.';
 if(!safeURL(values.website))errors.website='https:// ile başlayan geçerli bir web adresi yazın.';
 if(values.flexible!=='1'&&(!/^\d{4}-\d{2}-\d{2}$/.test(values.date)||!Number.isFinite(Date.parse(values.date))||new Date(values.date).toISOString().slice(0,10)!==values.date||values.date<new Date().toLocaleDateString('sv-SE',{timeZone:'Europe/Istanbul'})))errors.date='Bugün veya sonrası bir tarih seçin ya da esnek tarihi işaretleyin.';
 if(values.flexible==='1')values.date='';
 if(values.brief.length<20)errors.brief='İhtiyacınızı en az 20 karakterle anlatın.';
 if(values.material_url&&!safeURL(values.material_url))errors.material_url='Geçerli bir HTTPS bağlantısı yazın.';
 if(values.name.length<2||/[\r\n]/.test(values.name))errors.name='Yetkili adını yazın.';
 if(!/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(values.email))errors.email='Geçerli bir e-posta adresi yazın.';
 return {values,errors};
}
export function receiveApplication(values,token,ip,now=Math.floor(Date.now()/1000)){
 const tokenHash=hash(token),body=JSON.stringify(values),messageHash=hash(body),prior=one('SELECT id,message_hash FROM partnership_requests WHERE token_hash=?',tokenHash);
 if(prior)return prior.message_hash===messageHash?{accepted:true,id:prior.id}:{error:'Bu form zaten gönderildi. Yeni başvuru için sayfayı yenileyin.',status:409};
 for(const [source,window,limit]of [['ip:'+ip,3600,5],['email:'+values.email.toLowerCase(),3600,3],['global',86400,100]]){
  const key=sign(source),row=one('SELECT * FROM partnership_limits WHERE key=?',key);
  if(row&&row.window_start>now-window&&row.count>=limit)return {error:'Başvuru sınırına ulaşıldı. Daha sonra yeniden deneyin.',status:429};
 }
 if(one("SELECT count(*) n FROM partnership_requests WHERE status='new'").n>=500)return {error:'Başvurular şu anda yoğun. Lütfen e-posta ile ulaşın.',status:503};
 run('DELETE FROM partnership_limits WHERE key IN (SELECT key FROM partnership_limits WHERE window_start<? LIMIT 100)',now-86400);
 for(const [source,window]of [['ip:'+ip,3600],['email:'+values.email.toLowerCase(),3600],['global',86400]])run('INSERT INTO partnership_limits VALUES(?,?,1) ON CONFLICT(key) DO UPDATE SET count=CASE WHEN window_start<=? THEN 1 ELSE count+1 END,window_start=CASE WHEN window_start<=? THEN ? ELSE window_start END',sign(source),now,now-window,now-window,now);
 const id=Number(run('INSERT INTO partnership_requests(payload,token_hash,message_hash,created_at,updated_at) VALUES(?,?,?,?,?)',body,tokenHash,messageHash,now,now).lastInsertRowid);event(id,'visitor','application',now);return {accepted:true,id};
}
export const requestById=id=>one('SELECT * FROM partnership_requests WHERE id=?',id);
export const currentQuote=r=>r?.current_quote_id?one('SELECT * FROM partnership_quotes WHERE id=?',r.current_quote_id):null;
export function quoteByToken(token){if(!partnershipReady()||!/^([a-f0-9]{64})$/.test(token||''))return null;return one('SELECT q.* FROM partnership_quotes q JOIN partnership_requests r ON r.current_quote_id=q.id WHERE q.token_hash=? AND r.status NOT IN (\'cancelled\',\'rejected\')',hash(token));}
export function event(id,actor,action,now){run('INSERT INTO partnership_events(request_id,actor,action,created_at) VALUES(?,?,?,?)',id,String(actor).slice(0,150),action,now);}
const fail=(error,status=409)=>({error,status});
function update(r,actor,action,changes,now){
 const keys=Object.keys(changes);run('UPDATE partnership_requests SET '+(keys.length?keys.map(k=>k+'=?').join(',')+',':'')+'version=version+1,updated_at=? WHERE id=?',...Object.values(changes),now,r.id);event(r.id,actor,action,now);return {saved:true};
}
export function capturedRequest(id,version){const r=requestById(id);if(!r)return fail('Başvuru bulunamadı.',404);if(!/^\d+$/.test(String(version))||Number(version)!==r.version)return fail('Başvuru değişti. Yazdıklarınız korunuyor; güncel kaydı açıp karşılaştırın.');return r;}
export const parseMoney=v=>/^\d{1,8}(?:[.,]\d{1,2})?$/.test(String(v))?Math.round(Number(String(v).replace(',','.'))*100):NaN;
export function parseDate(v){if(!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(String(v)))return NaN;const stamp=Date.parse(v+':00+03:00')/1000;return Number.isFinite(stamp)&&new Date(stamp*1000+10800000).toISOString().slice(0,16)===v?stamp:NaN;}
export function overlaps(from,until,id,now){return from>0&&!!one(`SELECT q.id FROM partnership_quotes q JOIN partnership_requests r ON r.current_quote_id=q.id WHERE r.id<>? AND r.status IN ('offered','accepted','paid','completed','refund_pending') AND (r.paid_quote_id=q.id OR q.expires_at>?) AND q.visible_from<? AND q.visible_until>? LIMIT 1`,id,now,until,from);}
export function managePartnership(id,version,action,input,actor,now=Math.floor(Date.now()/1000)){
 const r=capturedRequest(id,version);if(r.error)return r;const q=currentQuote(r);
 if(action==='quote'){
  if(!salesEnabled()||!partnershipReady())return fail('Ücretli satış kapalı. Önce ödeme hesabını doğrulayın.');
  if(r.paid_quote_id||['refund_pending','refunded','completed','cancelled','rejected'].includes(r.status))return fail('Bu başvuru için yeni teklif oluşturulamaz. İade veya yeni başvuru kullanın.');
  if(one('SELECT 1 FROM partnership_publications WHERE request_id=?',r.id))return fail('Bağlı taslağı olan teklif değiştirilemez. Yeni bir başvuru oluşturun.');
  const net=parseMoney(input.net),vat=parseMoney(input.vat),publish=parseDate(input.publish_at),expires=parseDate(input.expires_at),from=input.visible_from?parseDate(input.visible_from):0,until=input.visible_until?parseDate(input.visible_until):0;
  const title=String(input.title||'').trim(),scope=String(input.scope||'').trim(),material=String(input.material||'').trim(),terms=String(input.terms||'').trim();
  if(!title||title.length>300||scope.length<20||scope.length>5000||material.length<20||material.length>30000||terms.length<20||terms.length>8000||!Number.isSafeInteger(net)||net<1||!Number.isSafeInteger(vat)||vat<0||!Number.isFinite(publish)||publish<=now||!Number.isFinite(expires)||expires<=now||expires>publish||!Number.isFinite(from)||!Number.isFinite(until)||!((from===0&&until===0)||(from>=publish&&until>from)))return fail('Teklif alanlarını kontrol edin. Bitiş başlangıçtan sonra, teklif son tarihi yayın tarihinden önce olmalı.',422);
  if(JSON.parse(r.payload).service==='visibility'&&!from)return fail('Ek görünürlük için başlangıç ve bitiş girin.',422);
  if(overlaps(from,until,r.id,now))return fail('Ana sayfa alanı bu tarihlerde başka bir teklife ayrılmış.');
  const quoteId=randomBytes(16).toString('hex'),revision=Number(one('SELECT coalesce(max(revision),0)+1 n FROM partnership_quotes WHERE request_id=?',r.id).n);
  run('INSERT INTO partnership_quotes(id,request_id,revision,token_hash,title,scope,material,terms,net,vat,total,publish_at,visible_from,visible_until,expires_at,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)',quoteId,r.id,revision,hash(quoteToken(quoteId)),title,scope,material,terms,net,vat,net+vat,publish,from,until,expires,now);
  return update(r,actor,'quote:'+revision,{current_quote_id:quoteId,status:'offered',payment_url:''},now);
 }
 if(action==='payment-link'){
  if(!salesEnabled()||r.status!=='accepted'||!q?.accepted_at||q.expires_at<=now)return fail('Geçerli kabul edilmiş teklif ve açık satış gereklidir.');
  const url=safeURL(input.payment_url,{payment:true});if(!url)return fail('iyzico veya PayTR panelinden alınmış HTTPS ödeme bağlantısı girin.',422);
  return update(r,actor,action,{payment_url:url},now);
 }
 if(action==='paid'){
  if(!salesEnabled()||r.status!=='accepted'||!r.payment_url||!q?.accepted_at||q.expires_at<=now)return fail('Ödeme bu teklife işlenemez. Süre dolduysa tarih ve teklif yeniden değerlendirilmelidir.');
  const reference=String(input.reference||'').trim();if(reference.length<3||reference.length>200||input.verified!=='1')return fail('Sağlayıcı panelinden kontrolü onaylayın ve işlem referansını yazın.',422);
  if(one('SELECT id FROM partnership_requests WHERE payment_reference=?',reference))return fail('Bu ödeme referansı zaten kullanılmış.');
  if(overlaps(q.visible_from,q.visible_until,r.id,now))return fail('Görünürlük tarihleri artık uygun değil; yeni tarih veya iade değerlendirin.');
  return update(r,actor,action,{status:'paid',paid_quote_id:q.id,payment_reference:reference},now);
 }
 if(action==='invoice'){if(!r.paid_quote_id)return fail('Önce ödeme doğrulanmalı.');const reference=String(input.reference||'').trim();if(!reference||reference.length>200)return fail('Fatura referansı girin.',422);return update(r,actor,action,{invoice_reference:reference},now);}
 if(action==='complete'){if(r.status!=='paid'||!one("SELECT 1 FROM partnership_publications x JOIN posts p ON p.id=x.post_id WHERE x.request_id=? AND p.status='published'",r.id)||!r.invoice_reference||q.visible_until>now)return fail('Yayın, fatura ve varsa tanıtım süresi tamamlanmış olmalı.');return update(r,actor,action,{status:'completed'},now);}
 if(['needs_info','rejected','cancelled','refund_pending','refunded','note'].includes(action)){
  const note=String(input.note||'').trim();if(note.length<3||note.length>5000)return fail('İşlem gerekçesini 3 ile 5.000 karakter arasında yazın.',422);
  if(['needs_info','rejected','cancelled'].includes(action)&&(r.paid_quote_id||['rejected','cancelled','refunded'].includes(r.status)))return fail('Bu durum değişikliği yapılamaz. Ödenen işlerde iade akışını kullanın.');
  if(action==='refund_pending'&&!['paid','completed'].includes(r.status))return fail('Yalnız ödenen işler için iade başlatılabilir.');
  if(action==='refunded'){
   const reference=String(input.reference||'').trim();if(r.status!=='refund_pending'||reference.length<3||reference.length>200||input.verified!=='1')return fail('İade bekleyen kayıtta sağlayıcı teyidi ve referansı gerekli.',422);
   return update(r,actor,action,{status:'refunded',note,refund_reference:reference,payment_url:''},now);
  }
  return update(r,actor,action,{note,...(action==='note'?{}:{status:action,...(['cancelled','rejected'].includes(action)?{payment_url:''}:{})})},now);
 }
 return fail('Geçersiz işlem.',400);
}
export function acceptQuote(token,quoteId,now=Math.floor(Date.now()/1000)){
 if(!salesEnabled())return fail('Ücretli satış şu anda kapalı.');const q=quoteByToken(token);if(!q||q.id!==quoteId)return fail('Teklif artık geçerli değil.',404);
 const r=requestById(q.request_id);if(q.expires_at<=now)return fail('Teklifin süresi doldu. Yeni teklif isteyin.',410);
 if(q.accepted_at&&r.status==='accepted')return {saved:true};
 if(r.status!=='offered')return fail('Teklif şu anda kabul edilemiyor.');if(overlaps(q.visible_from,q.visible_until,r.id,now))return fail('Tarih artık uygun değil. Ekiple iletişime geçin.');
 run('UPDATE partnership_quotes SET accepted_at=? WHERE id=?',now,q.id);return update(r,'customer','accept:'+q.revision,{status:'accepted'},now);
}
export function createSponsorDraft(id,version,category,author,actor){
 return withContentWrite('post',0,0,actor,'partnership-draft',()=>{
  const r=capturedRequest(id,version);if(r.error)return r;const q=currentQuote(r);
  if(!q?.accepted_at||r.status!=='paid'||one('SELECT 1 FROM partnership_publications WHERE request_id=?',r.id))return fail('Geçerli kabul edilmiş teklif gerekli; taslak zaten oluşturulmuş olabilir.');
  if(!one('SELECT id FROM categories WHERE id=?',category)||!one('SELECT id FROM members WHERE id=?',author))return fail('Yazar ve kategori seçin.',422);
  const brand=JSON.parse(r.payload).brand,slug=slugify(q.title)+'-sponsor-'+r.id;
  const content=q.material.split(/\n\s*\n/).map(p=>'<p>'+escape(p).replace(/\n/g,'<br>')+'</p>').join('');
  const postId=Number(run("INSERT INTO posts(title,slug,content,excerpt,category_id,author_id,status,search_text,created_at,updated_at) VALUES(?,?,?,?,?,?,'draft',?,?,?)",q.title,slug,content,plain(q.material).slice(0,230),category,author,searchable(q.title+' '+q.material),Math.floor(Date.now()/1000),Math.floor(Date.now()/1000)).lastInsertRowid);
  run('INSERT INTO partnership_publications VALUES(?,?,?,?)',postId,r.id,q.id,brand);update(r,actor,'draft',{},Math.floor(Date.now()/1000));return {id:postId};
 });
}
export const sponsorForPost=id=>one('SELECT x.*,r.status,r.paid_quote_id,r.current_quote_id,q.publish_at FROM partnership_publications x JOIN partnership_requests r ON r.id=x.request_id JOIN partnership_quotes q ON q.id=x.quote_id WHERE x.post_id=?',id||0);
export function publicationError(id,status,now=Math.floor(Date.now()/1000)){
 const s=sponsorForPost(id);return status==='published'&&s&&(!(s.paid_quote_id===s.quote_id&&s.current_quote_id===s.quote_id&&['paid','completed'].includes(s.status))||s.publish_at>now)?'Sponsorlu içerik için güncel teklif, doğrulanmış ödeme ve yayın tarihinin gelmesi gereklidir.':'';
}
// The existing article pipeline owns sanitization. Preserve its media markup and
// only qualify outbound links after all rich-content transformations.
export function sponsoredHTML(html){
 const doc=parseDocument(html);for(const node of findAll(n=>n.name==='a',doc.children)){
  let external=false;try{external=new URL(node.attribs.href,SITE).origin!==new URL(SITE).origin;}catch{}
  if(external)node.attribs.rel=[...new Set((node.attribs.rel||'').split(/\s+/).concat(['sponsored','noopener','noreferrer']))].filter(Boolean).join(' ');
 }return doc.children.map(n=>getOuterHTML(n,{encodeEntities:'utf8'})).join('');
}
export function activeSponsor(now=Math.floor(Date.now()/1000)){return one(`SELECT p.id,p.slug,p.title,p.excerpt,x.brand,q.visible_until FROM partnership_publications x JOIN posts p ON p.id=x.post_id JOIN partnership_requests r ON r.id=x.request_id JOIN partnership_quotes q ON q.id=x.quote_id WHERE p.status='published' AND r.status='paid' AND r.current_quote_id=q.id AND r.paid_quote_id=q.id AND q.visible_from<=? AND q.visible_until>? ORDER BY q.visible_from LIMIT 1`,now,now);}
