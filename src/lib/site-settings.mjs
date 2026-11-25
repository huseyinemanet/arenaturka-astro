import {requestMemo} from './request-performance.mjs';
import {safeEqual} from './core.mjs';
import {db} from './db.mjs';
import {mediaUrl} from './asset-identity.mjs';
export const settingGroups=[
 {id:'identity',section:'genel',title:'Site kimliği',description:'Site adı ve arama / paylaşım önizlemelerinde kullanılan metinler.',fields:[
  {key:'site_title',name:'title',label:'Site adı',type:'text',default:'ArenaTurka',max:100,required:true},
  {key:'home_title',label:'Anasayfa başlığı',type:'text',default:'ArenaTurka: Oyun ve Teknoloji Haberleri, Rehberler ve İncelemeler',max:160,required:true},
  {key:'site_description',label:'Site açıklaması',type:'textarea',default:'Oyun ve teknoloji haberleri, oyun rehberleri, hileler ve incelemeler. ArenaTurka topluluk arşivini keşfedin.',max:320,required:true}
 ]},
 {id:'membership',section:'genel',title:'Üyelik',description:'Google veya doğrulanmış e-posta ile yeni üyelik.',fields:[{key:'member_registration_enabled',label:'Yeni üyelik',type:'select',default:'0',options:[['1','Açık'],['0','Kapalı']],help:'Kapalıyken mevcut üyeler giriş yapabilir. E-posta ile kayıt için gönderim hizmeti yapılandırılmalıdır.'}]},
 {id:'footer',section:'genel',title:'Alt bilgi',description:'Tüm sayfalarda görünen alt bilgi metinleri. Düz metin kullanılır.',fields:[
  {key:'copyright_name',label:'Telif hakkı sahibi',type:'text',default:'ArenaTurka',max:100,required:true},
  {key:'footer_note',label:'Alt bilgi notu',type:'text',default:'Tüm hakları saklıdır.',max:200}
 ]},
 {id:'lists',section:'okuma',title:'Listeleme',description:'Ziyaretçi arşivleri ve yönetim listeleri için sayfa boyutları.',fields:[
  {key:'admin_page_size',label:'Liste başına kayıt',type:'select',default:'20',options:['10','20','50','100']},
  {key:'archive_page_size',label:'Arşiv sayfası başına haber',type:'select',default:'10',options:['5','10','20','30'],help:'Haber, kategori, etiket, yazar ve arama listeleri için geçerlidir. Anasayfa düzeni değişmez.'}
 ]},
 {id:'comments',section:'tartisma',title:'Yorum tercihleri',description:'Şüpheli yorumlar incelemeye, spam karantinaya alınır. Otomatik onay varsayılan olarak kapalıdır.',fields:[
  {key:'comment_auto_approve',label:'Güvenilir üyeleri otomatik onayla',type:'select',default:'0',options:[['0','Kapalı'],['1','Açık']]},
  {key:'comment_trust_count',label:'Güven için gereken onaylı yorum',type:'number',default:'5',min:1,max:100},
  {key:'comment_blocked_words',label:'İncelemeye alınacak kelime ve ifadeler',type:'textarea',default:'',max:4000,help:'Her satıra bir ifade. Eşleşen yorumlar silinmez.'},
  {key:'comment_blocked_domains',label:'Karantinaya alınacak alan adları',type:'textarea',default:'',max:4000,help:'Her satıra protokol olmadan bir alan adı.'},
  {key:'comments_enabled',label:'Yeni yorum kabulü',type:'select',default:'1',options:[['1','Açık'],['0','Kapalı']]},
  {key:'guest_comments_enabled',label:'Ziyaretçi yorumları',type:'select',default:'1',options:[['1','Açık'],['0','Yalnız giriş yapan üyeler']]},
  {key:'comment_max_length',label:'Yorum karakter sınırı',type:'number',default:'5000',min:100,max:5000},
  {key:'comment_interval',label:'İki yorum arası bekleme (saniye)',type:'number',default:'60',min:60,max:3600},
  {key:'comment_hourly_limit',label:'Saatlik yorum sınırı',type:'number',default:'5',min:1,max:5},
  {key:'comment_link_limit',label:'Yorum başına bağlantı sınırı',type:'number',default:'3',min:0,max:3,help:'0 seçilirse bağlantı içeren yorum kabul edilmez.'},
  {key:'comment_close_days',label:'Eski haberlerde yorumları kapat',type:'number',default:'0',min:0,max:3650,help:'İlk yayından itibaren gün sayısı. 0: otomatik kapatma yok. Mevcut yorumlar görünür kalır.'}
 ]}
];
settingGroups.splice(1,0,{id:'maintenance',section:'genel',title:'Bakım modu',description:'Açıldığında ziyaretçiler haberler yerine bakım sayfasını görür. Yönetici girişi yapmış oturumlar siteyi normal görür.',fields:[
 {key:'maintenance_enabled',label:'Bakım modu',type:'checkbox',default:'0',checkboxLabel:'Bakım modunu etkinleştir',help:'İşaretliyken ziyaretçilere 503 bakım sayfası gösterilir.'},
 {key:'maintenance_subject',label:'Görüntülenecek başlık',type:'text',default:'Bakım Modu',max:120,required:true},
 {key:'maintenance_message',label:'Görüntülenecek mesaj',type:'textarea',default:'Sevgili okurlar... Veritabanının eski bir yedeğini geri yüklemeye çalışıyoruz. Her şey yeniden hazır olduğunda site tekrar yayında olacak ve yeniden sizlerle birlikte olacağız!',max:1000,required:true}
]});
settingGroups.splice(2,0,{id:'html-cache',section:'genel',title:'Sayfa önbelleği',description:'Açıkken sık okunan haber sayfalarının bir kopyası kısa süre bellekte tutulur ve ziyaretçilere hazır kopya verilir. Giriş yapmış üyeler, yönetim ve kişisel sayfalar hiçbir zaman kopyalanmaz. Kapatınca bellekteki kopyalar hemen silinir; yayın gerekmez.',fields:[
 {key:'html_cache_enabled',label:'Sayfa önbelleği',type:'checkbox',default:'0',checkboxLabel:'Haber sayfalarını önbelleğe al',help:'İşaretli değilse her sayfa her seferinde yeniden hazırlanır. Bir sorun görürsen işareti kaldırıp kaydet; değişiklik hemen geçerli olur.'}
]});
settingGroups.splice(3,0,{id:'writing',section:'yazma',title:'Haber varsayılanları',description:'Yalnız yeni haberler için geçerlidir.',fields:[
 {key:'default_category_id',label:'Varsayılan haber kategorisi',type:'category',default:'0',help:'Yeni haberlerde seçili gelir; mevcut haberlerin kategorisi değişmez.'}
]});
settingGroups.push({id:'media',section:'medya',title:'Medya tercihleri',description:'Medya kütüphanesi ve görsel yükleme kuralları.',fields:[
 {key:'admin_media_page_size',label:'Sayfa başına medya',type:'select',default:'48',options:['24','48','96']},
 {key:'upload_max_mb',label:'Dosya başına yükleme sınırı (MB)',type:'number',default:'15',min:1,max:15,help:'PNG, JPG, WebP, GIF ve AVIF için en fazla 15 MB.'}
]});
settingGroups.push({id:'related',section:'okuma',title:'Benzer haberler',description:'Haberin altındaki öneri alanı ve carousel görünümü.',fields:[
 {key:'related_enabled',label:'Benzer haberler',type:'select',default:'1',options:[['1','Göster'],['0','Gizle']]},
 {key:'related_title',label:'Bölüm başlığı',type:'text',default:'Okumaya devam et',max:80,required:true},
 {key:'related_count',label:'Toplam haber sayısı',type:'number',default:'9',min:1,max:24,help:'Önce ortak etiketler, sonra aynı kategori tercih edilir. Yeterli haber yoksa mevcut sayı gösterilir.'},
 {key:'related_columns',label:'Masaüstünde görünen kart',type:'select',default:'3',options:['2','3','4'],help:'Mobilde tek kart gösterilir.'},
 {key:'related_step',label:'Kaydırma adımı',type:'select',default:'auto',options:[['auto','Görünen kart grubu'],['1','Tek haber']]},
 {key:'related_loop',label:'Sonsuz döngü',type:'select',default:'0',options:[['0','Kapalı'],['1','Açık']],help:'Yeterli kart varsa son gruptan ilk gruba devam eder.'},
 {key:'related_speed',label:'Geçiş hızı',type:'select',default:'25',options:[['15','Hızlı'],['25','Normal'],['40','Yavaş']],help:'Hareket azaltma tercihinde animasyon uygulanmaz.'},
 {key:'related_arrows',label:'Yön okları',type:'select',default:'1',options:[['1','Göster'],['0','Gizle']]},
 {key:'related_dots',label:'Sayfa noktaları',type:'select',default:'1',options:[['1','Göster'],['0','Gizle']],help:'Oklar ve noktalar kapalı olsa da dokunarak, sürükleyerek veya klavyeyle gezinilebilir.'}
]});
settingGroups.push({id:'performance',section:'performans',title:'Yükleme tercihleri',description:'Ziyaretçi sayfalarında fontların ve Analytics betiğinin nasıl yükleneceğini yönet.',fields:[
 {key:'public_font_loading',label:'Yazı tiplerinin yüklenmesi',type:'select',default:'auto',options:[['auto','Otomatik'],['always','Her zaman'],['never','Hiçbir zaman']],help:'Yazı tipleri indirilirken metinlerin nasıl görüneceğini seç. Otomatik önerilen ayarları kullanır. Her zaman seçildiğinde metinler önce cihazın yazı tipiyle gösterilir. Hiçbir zaman seçildiğinde site yazı tipi yüklenene kadar metinler kısa süre görünmeyebilir.'},
 {key:'defer_tracking_script',label:'Google Analytics',type:'checkbox',default:'0',checkboxLabel:'Analytics’i sayfa yüklendikten sonra başlat',help:'Sayfanın daha hızlı açılması için Analytics’in yüklenmesini bekletir. Sayfadan hemen ayrılan ziyaretçiler raporlara yansımayabilir.'}
]});
settingGroups.push({id:'accessibility',section:'genel',title:'Erişilebilirlik',description:'Hareket hassasiyeti olan ziyaretçiler için görünüm tercihi.',fields:[
 {key:'respect_reduced_motion',label:'Hareketi azalt',type:'checkbox',default:'1',checkboxLabel:'Ziyaretçinin hareket azaltma tercihine uy',help:'Cihazında hareketi azaltmayı seçen ziyaretçiler için animasyonları ve yumuşak kaydırmayı kapatır.'}
]});
settingGroups.push({id:'site-images',section:'genel',title:'Site görselleri',description:'Tarayıcı sekmelerinde, cihaz ana ekranında ve bağlantı paylaşımlarında kullanılan görseller.',fields:[
 {key:'site_favicon_light',label:'Favicon · açık görünüm',type:'image',default:'',help:'64 × 64 piksel kare görsel önerilir.'},
 {key:'site_favicon_dark',label:'Favicon · koyu görünüm',type:'image',default:'',help:'Koyu tarayıcı sekmelerinde kullanılacak 64 × 64 piksel görsel.'},
 {key:'site_social_image',label:'Paylaşım görseli',type:'image',default:'',help:'1200 × 630 piksel önerilir. Kapağı olan haberlerde haberin kendi görseli kullanılır.'},
 {key:'site_touch_icon',label:'Apple dokunmatik simgesi',type:'image',default:'',help:'Ana ekrana eklenen site için 180 × 180 piksel kare PNG önerilir.'}
]});
export const settingsSections=[['genel','Genel'],['yazma','Yazma'],['okuma','Okuma'],['tartisma','Tartışma'],['medya','Medya'],['emojiler','Emojiler'],['performans','Performans']].map(([id,title])=>({id,title,path:'/admin/ayarlar'+(id==='genel'?'':'/'+id)}));
export const settingsSection=id=>settingsSections.find(section=>section.id===id);
export const sectionFields=id=>settingGroups.filter(group=>group.section===id).flatMap(group=>group.fields);
export const settingFields=settingGroups.flatMap(g=>g.fields);
export function siteSetting(key){const field=settingFields.find(f=>f.key===key);if(!field)throw new Error('Unknown site setting');const value=requestMemo('site-setting:'+key,()=>db.prepare('SELECT value FROM settings WHERE key=?').get(key))?.value??field.default;if(key==='default_category_id'&&!db.prepare('SELECT id FROM categories WHERE id=?').get(Number(value)))return String(db.prepare('SELECT id FROM categories ORDER BY name LIMIT 1').get()?.id??0);return value;}
export function validateSettings(form,section=String(form.get('settings_section')||'')){
 if(!settingsSection(section))return {error:'Geçersiz ayar bölümü.',errors:{}};
 const fields=sectionFields(section),values={},errors={},allowed=new Set(fields.map(field=>field.name||field.key));
 for(const key of form.keys())if(!['csrf','action','settings_section'].includes(key)&&!allowed.has(key))return {error:'Bu bölümün dışında bir ayar gönderildi.',errors:{}};
 for(const field of fields){
  const name=field.name||field.key,value=field.type==='checkbox'?(form.getAll(name).includes('1')?'1':'0'):String(form.get(name)??'').trim();values[field.key]=value;
  if(field.type==='checkbox'){if(form.getAll(name).some(v=>!['0','1'].includes(v))||form.getAll(name).length>1)errors[field.key]='Geçersiz değer.';}
  else if(form.getAll(name).length!==1)errors[field.key]='Bu alanı doldurun.';
  else if(field.required&&!value)errors[field.key]=field.label+' gerekli.';
  else if(['text','textarea'].includes(field.type)&&value.length>field.max)errors[field.key]='En fazla '+field.max+' karakter girin.';
  else if(field.type==='select'&&!field.options.some(option=>(Array.isArray(option)?option[0]:option)===value))errors[field.key]='Geçerli bir seçenek seçin.';
  else if(field.type==='number'&&(!/^\d+$/.test(value)||!Number.isSafeInteger(Number(value))||Number(value)<field.min||Number(value)>field.max))errors[field.key]=field.min+' ile '+field.max+' arasında bir tam sayı girin.';
  else if(field.type==='image'&&value&&!db.prepare('SELECT filename,original_url,cloudinary_url FROM media WHERE filename=? OR original_url=? OR cloudinary_url=?').all(value.startsWith('/media/')?value.slice(7):'',value,value).some(item=>mediaUrl(item)===value))errors[field.key]='Medya kütüphanesinden bir görsel seçin.';
  else if(field.type==='category'&&(!/^\d+$/.test(value)||!db.prepare('SELECT id FROM categories WHERE id=?').get(Number(value))))errors[field.key]='Mevcut bir kategori seçin.';
 }
 return {values,errors,...(Object.keys(errors).length?{error:'İşaretli alanları kontrol edin. Değişiklikler kaydedilmedi.'}:{})};
}
/** @returns {import('./db-types').SettingsResult} */
export function submitSettings(form,admin,section){
 if(!admin||!safeEqual(String(form.get('csrf')||''),admin.csrf))return {error:'Oturum doğrulaması başarısız. Sayfayı yenileyip tekrar deneyin.',errors:{},status:403,values:Object.fromEntries(sectionFields(section).map(field=>[field.key,field.type==='checkbox'?(form.get(field.name||field.key)?'1':'0'):String(form.get(field.name||field.key)??'')]))};
 if(form.get('settings_section')!==section)return {error:'Geçersiz ayar bölümü.',errors:{},status:400};
 const result=validateSettings(form,section);if(result.error)return {...result,status:400};
 saveSettings(result.values);return {...result,saved:true,status:303};
}
export function commentAvailability(post,member,now=Math.floor(Date.now()/1000)){
 if(siteSetting('comments_enabled')==='0')return {open:false,reason:'Bu habere yeni yorum kabul edilmiyor.'};
 const days=Number(siteSetting('comment_close_days'));
 if(days>0&&now>=Number(post.created_at)+days*86400)return {open:false,reason:'Bu haber için yorum süresi doldu.'};
 if(!member&&siteSetting('guest_comments_enabled')==='0')return {open:false,login:true,reason:'Yorum yapmak için giriş yapın.'};
 return {open:true};
}
export const uploadLimitMB=()=>Number(siteSetting('upload_max_mb'));
export function saveSettings(values){
 db.exec('BEGIN IMMEDIATE');
 try{const put=db.prepare('INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value');for(const [key,value] of Object.entries(values))put.run(key,value);db.exec('COMMIT');}
 catch(error){db.exec('ROLLBACK');throw error;}
}

export function maintenanceState(){
 const get=key=>db.prepare('SELECT value FROM settings WHERE key=?').get(key)?.value;
 const field=key=>settingFields.find(f=>f.key===key).default;
 return {enabled:get('maintenance_enabled')==='1',subject:String(get('maintenance_subject')||field('maintenance_subject')),message:String(get('maintenance_message')||field('maintenance_message'))};
}
