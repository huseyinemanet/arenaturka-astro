import {readFile, stat, access} from 'node:fs/promises';
import {constants} from 'node:fs';
import {join} from 'node:path';
import os from 'node:os';
import {db, DATA_DIR, setting} from './db.mjs';
import {SEO} from './site-config.mjs';
import {readHostStatus, stateLabels, driveBackupStatus} from './technical-status.mjs';

const formatGB = value => new Intl.NumberFormat('tr-TR',{maximumFractionDigits:1}).format(value / (value < 1e9 ? 1e6 : 1e9)) + (value < 1e9 ? ' MB' : ' GB');
const missing = 'Doğrulanamadı';
const yes = value => value ? 'Evet' : 'Hayır';
const date = value => value && Number.isFinite(Date.parse(value)) ? new Intl.DateTimeFormat('tr-TR',{dateStyle:'medium',timeStyle:'medium',timeZone:'Europe/Istanbul'}).format(new Date(value)) : missing;
const duration = seconds => `${Math.floor(seconds/86400)} gün ${Math.floor(seconds%86400/3600)} saat ${Math.floor(seconds%3600/60)} dakika`;
const count = table => {try{return db.prepare(`SELECT COUNT(*) n FROM ${table}`).get().n;}catch{return 'Tablo mevcut değil';}};
const pragma = name => Object.values(db.prepare(`PRAGMA ${name}`).get() || {})[0] ?? missing;
async function fileSize(path) {try {return formatGB((await stat(path)).size);} catch {return 'Dosya yok veya okunamıyor';}}
async function permission(path) {
 try {
  const info=await stat(path);
  const allowed=async mode=>{try{await access(path,mode);return true;}catch{return false;}};
  return `Okunabilir: ${yes(await allowed(constants.R_OK))} · Yazılabilir: ${yes(await allowed(constants.W_OK))} · İzin: ${(info.mode & 0o777).toString(8)}`;
 } catch {return 'Yok veya erişilemiyor';}
}

// Deliberate allowlist: never serialize environment, settings, sessions or member records.
import {databaseIntegrity} from './database-integrity.mjs';
export async function readSiteHealthInfo() {
 const host=await readHostStatus(DATA_DIR);
 const backup=driveBackupStatus(host);
 const manifest=JSON.parse(await readFile(join(process.cwd(),'package.json'),'utf8'));
 const memory=process.memoryUsage();
 const generatedAt=new Date().toISOString();
 const hostValue=value=>value==null?missing:String(value)+(host?.stale?' (eski ölçüm)':'');
 const software=key=>hostValue(host?.software?.find(row=>row.key===key)?.installed);
 const media=db.prepare('SELECT COUNT(*) n,COALESCE(SUM(size),0) bytes,SUM(CASE WHEN cloudinary_url IS NOT NULL AND cloudinary_url!=\'\' THEN 1 ELSE 0 END) cloud FROM media').get();
 const statuses=table=>db.prepare(`SELECT status,COUNT(*) n FROM ${table} GROUP BY status ORDER BY status`).all().map(row=>`${row.status}: ${row.n}`).join(' · ')||'Kayıt yok';
 const sections=[
  {id:'site',title:'Site ve uygulama',rows:[['Site adı',setting('site_title','ArenaTurka')],['Site adresi',SEO.origin],['Ortam',SEO.indexable?'Üretim':'Test / staging'],['Arama motorları',SEO.indexable?'Dizine ekleme açık':'Dizine ekleme kapalı (noindex)'],['Dil','Türkçe (tr-TR)'],['Gösterim saat dilimi','Europe/Istanbul'],['Çalışma biçimi','Astro · sunucuda oluşturma (SSR)'],['Uygulama paketi',manifest.name],['Rapor zamanı',date(generatedAt)]]},
  {id:'runtime',title:'Çalışma ortamı',note:'Uygulama/konteyner değerleri. Sunucu ölçümleri ayrı bölümde.',rows:[['Node.js',process.versions.node],['V8',process.versions.v8],['OpenSSL',process.versions.openssl],['İşletim sistemi / çekirdek',`${os.type()} ${os.release()}`],['Platform / mimari',`${process.platform} / ${process.arch}`],['Node ortamı',process.env.NODE_ENV==='production'?'production':'development / belirtilmemiş'],['Süreç çalışma süresi',duration(process.uptime())],['Süreç RSS belleği',formatGB(memory.rss)],['JavaScript heap kullanımı',formatGB(memory.heapUsed)],['JavaScript heap kapasitesi',formatGB(memory.heapTotal)],['Çalışma dizini',process.cwd()]]},
  {id:'host',title:'Sunucu ve servisler',note:'Dakikalık ölçüm; eski veya eksik veriler güncel sağlık sonucu sayılmaz.',rows:[['Ölçüm zamanı',date(host?.collectedAt)],['Ölçüm durumu',!host?'Ölçüm alınamadı':host.stale?'Eski ölçüm':'Güncel'],['Sunucu çalışma süresi',hostValue(host&&duration(host.uptimeSeconds))],['İşlemci çekirdek sayısı',hostValue(host?.cpuCount)],['1 dakika yük ortalaması',hostValue(host?.load1)],['İşlemci kullanımı (şu an / 1 saat ort. / 24 saat tepe)',hostValue(host?.cpu&&[host.cpu.percent,host.cpu.average1h,host.cpu.peak24h].map(value=>value===null?missing:'%'+value).join(' / '))],['Disk toplam / kullanılan / boş',hostValue(host&&[host.disk.total,host.disk.used,host.disk.free].map(formatGB).join(' / '))],['RAM toplam / kullanılabilir',hostValue(host&&[host.memory.total,host.memory.available].map(formatGB).join(' / '))],['Nginx',software('nginx')],['Docker Engine',software('docker')],['Docker Compose',software('compose')],...(host?.checks||[]).map(row=>[row.label,hostValue(`${stateLabels[row.state]||missing} · ${row.detail}`)])]},
  {id:'database',title:'Veritabanı',rows:[['Tür','SQLite (node:sqlite)'],['SQLite sürümü',db.prepare('SELECT sqlite_version() v').get().v],['Veritabanı dosyası',join(DATA_DIR,'arena.sqlite')],['Dosya boyutu',await fileSize(join(DATA_DIR,'arena.sqlite'))],['WAL dosyası',await fileSize(join(DATA_DIR,'arena.sqlite-wal'))],['Günlük modu',pragma('journal_mode')],['Yabancı anahtar denetimi',yes(pragma('foreign_keys')===1)],['Bekleme süresi (ms)',pragma('busy_timeout')],['Sayfa boyutu (bayt)',pragma('page_size')],['Sayfa sayısı',pragma('page_count')],['Boş sayfalar',pragma('freelist_count')],['Hızlı bütünlük kontrolü',await databaseIntegrity(DATA_DIR)],['Tablo sayısı',db.prepare("SELECT COUNT(*) n FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'").get().n]]},
  {id:'content',title:'İçerik ve topluluk',rows:[['Haberler',statuses('posts')],['Kaynak yorumlar',statuses('comments')],['Ziyaretçi yorumları',statuses('guest_comments')],['Kategoriler',count('categories')],['Etiketler',count('tags')],['Haber / etiket ilişkileri',count('post_tags')],['Üyeler',count('members')],['Üye grupları',count('member_groups')]]},
  {id:'media',title:'Medya ve yüklemeler',rows:[['Medya kaydı',media.n],['Kayıtlı dosyaların toplam boyutu',formatGB(media.bytes)],['Harici CDN bağlantılı kayıt',media.cloud||0],['Medya dizini',join(DATA_DIR,'media')],['İstek gövdesi üst sınırı','16 MiB'],['İzin verilen yükleme türleri','JPEG, PNG, GIF, WebP, AVIF']],note:'Boyutlar medya kayıtlarından hesaplanır. Dosya varlığı ve harici görsellere erişim sınanmaz.'},
  {id:'permissions',title:'Dizinler ve dosya izinleri',note:'Uygulama kullanıcısının izinleri okunur; dosyalar değişmez.',rows:await Promise.all([['Veri dizini',DATA_DIR],['SQLite dosyası',join(DATA_DIR,'arena.sqlite')],['Medya dizini',join(DATA_DIR,'media')],['Uygulama dizini',process.cwd()]].map(async([label,path])=>[label,`${path} · ${await permission(path)}`]))},
  {id:'integrations',title:'Harici hizmetler',note:'Yapılandırma gösterilir; bağlantının çalıştığı doğrulanmaz.',rows:[['Medya deposu',process.env.MEDIA_STORAGE_PROVIDER==='r2'&&process.env.R2_ACCESS_KEY_ID&&process.env.R2_SECRET_ACCESS_KEY&&process.env.MEDIA_PUBLIC_BASE_URL?'Cloudflare R2 yapılandırıldı':process.env.CLOUDINARY_CLOUD_NAME==='dr0lghkx2'&&process.env.CLOUDINARY_API_KEY&&process.env.CLOUDINARY_API_SECRET?'Cloudinary yapılandırıldı':'Eksik veya desteklenmeyen yapılandırma'],['Google ile giriş',process.env.GOOGLE_OAUTH_CLIENT_ID&&process.env.GOOGLE_OAUTH_CLIENT_SECRET?'Yapılandırılmış':'Yapılandırılmamış']]},
  {id:'backup',title:'Google Drive yedekleme',rows:[['Durum',stateLabels[backup.state]],['Açıklama',backup.detail],['Son doğrulanmış yedek',date(backup.createdAt)],["Drive’daki doğrulanmış sürüm",backup.retained??missing],['Saklama','Son 7 başarılı gün'],['Günlük plan','03:00 · Türkiye saati'],['Son tam depo kontrolü',date(backup.integrityAt)],['Son geri yükleme testi',date(backup.restoreAt)]],note:'Sunucuda kalıcı yedek tutulmaz. Drive işlemlerinin son doğrulanmış sonuçları gösterilir.'},
  {id:'errors',title:'Hata kayıtları',rows:[['Kayıt sayısı',db.prepare('SELECT COUNT(*) n FROM error_logs WHERE status<>404').get().n],['Son 24 saat',db.prepare('SELECT COUNT(*) n FROM error_logs WHERE status<>404 AND created_at>=?').get(Math.floor(Date.now()/1000)-86400).n],['Son 24 saatte 5xx',db.prepare('SELECT COUNT(*) n FROM error_logs WHERE status>=500 AND created_at>=?').get(Math.floor(Date.now()/1000)-86400).n],['Saklama sınırı','30 gün / en fazla 5.000 kayıt']]},
  {id:'packages',title:'Yazılım paketleri',note:'package-lock.json sürümleri. Güncellik kontrolü: Durum sekmesi.',rows:[]}
 ];
 try {
  const lock=JSON.parse(await readFile(join(process.cwd(),'package-lock.json'),'utf8'));
  sections.at(-1).rows=Object.keys({...manifest.dependencies,...manifest.devDependencies}).sort().map(name=>[name+(manifest.devDependencies?.[name]?' (geliştirme)':''),lock.packages?.['node_modules/'+name]?.version||missing]);
 } catch {sections.at(-1).rows=[['Paket sürümleri',missing]];}
 return {generatedAt,sections};
}
export function siteHealthReport({sections}) {
 return ['ArenaTurka · Site Sağlığı',...sections.flatMap(section=>['',`## ${section.title}`,...(section.note?[section.note]:[]),...section.rows.map(([label,value])=>`${label}: ${value}`)])].join('\n');
}
