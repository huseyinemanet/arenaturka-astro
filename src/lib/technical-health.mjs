import {databaseIntegrity} from './database-integrity.mjs';
import {databaseWriteStatus} from './database-admission.mjs';
import {errorLogStatus} from './error-log.mjs';
import {passwordPoolStatus} from './password-pool.mjs';
import {mailQueueStatus} from './member-mail-queue.mjs';
import {contactQueueStatus} from './contact-mail.mjs';
import {readSoftwareVersions} from './software-versions.mjs';
import {db, DATA_DIR} from './db.mjs';
import {readHostStatus, resourceState, overallState, driveBackupStatus} from './technical-status.mjs';
import {access, stat} from 'node:fs/promises';
import {constants} from 'node:fs';
import {join} from 'node:path';

// One health definition for the dashboard and the detailed technical page.
export async function readTechnicalHealth({wait=true}={}) {
const host = await readHostStatus(DATA_DIR), fresh = Boolean(host && !host.stale);
const percent = (used,total) => Math.round(used / total * 100);
let database = {label:'SQLite veritabanı',state:'unknown',detail:'Kontrol tamamlanamadı'}, storage = {label:'Veri dizini',state:'unknown',detail:'Kontrol tamamlanamadı'}, databaseSize = null;
try {
 const integrity = await databaseIntegrity(DATA_DIR,{wait});
 database = {label:'SQLite veritabanı',state:integrity,detail:integrity==='ok'?'Hızlı bütünlük kontrolü geçti':integrity==='error'?'Bütünlük kontrolünde hata':'Güncel bütünlük sonucu bekleniyor'};
 databaseSize = (await stat(join(DATA_DIR,'arena.sqlite'))).size;
} catch {database = {label:'SQLite veritabanı',state:'error',detail:'Veritabanı kontrol edilemedi'};}
try {await access(DATA_DIR,constants.R_OK|constants.W_OK);storage = {label:'Veri dizini',state:'ok',detail:'Okuma ve yazma izni var'};}
catch {storage = {label:'Veri dizini',state:'error',detail:'Okuma veya yazma izni eksik'};}
const mail=mailQueueStatus();
const contact=contactQueueStatus();
const contactCheck={label:'İletişim e-postaları',state:contact.counts.failed||contact.counts.retrying||contact.counts.pending>=40?'warning':'ok',detail:contact.counts.failed||contact.counts.retrying?'Gönderim hatası var; Bakım ekranında inceleyin':contact.counts.pending+' bekleyen iletişim mesajı'};
const mailCheck={label:'Üyelik e-postaları',state:!mail.worker.healthy?'error':!mail.worker.configured||mail.counts.failed||mail.counts.retrying||mail.counts.pending>=450?'warning':'ok',detail:!mail.worker.healthy?'E-posta işleyicisine ulaşılamıyor':!mail.worker.configured?'E-posta gönderimi yapılandırılmamış':mail.counts.failed||mail.counts.retrying?(mail.counts.failed+mail.counts.retrying)+' gönderimde hata; Bakım ekranında inceleyin':mail.counts.pending>=450?'E-posta kuyruğu kapasitesine yaklaştı':'İşleyici çalışıyor; '+mail.counts.pending+' bekleyen gönderim'};
const passwords=passwordPoolStatus();
const passwordCheck={label:'Giriş kapasitesi',state:process.env.ARENA_PASSWORD_MANAGED==='1'&&!passwords.ready?'error':passwords.waiting>=6?'warning':'ok',detail:process.env.ARENA_PASSWORD_MANAGED==='1'&&!passwords.ready?'Parola hesaplayıcısı yeniden başlatılıyor':passwords.active+' aktif hesaplama; '+passwords.waiting+' bekleyen / '+passwords.limits.waiting+' kapasite'};
const writes=databaseWriteStatus(),errors=errorLogStatus();
const databaseCapacityCheck={label:'Veritabanı yazma kapasitesi',state:writes.waiting>=24||errors.counts.rejected||errors.counts.timeouts||errors.counts.failed?'warning':'ok',detail:writes.waiting+' bekleyen / '+writes.limits.capacity+' kapasite; '+(errors.counts.rejected+errors.counts.timeouts+errors.counts.failed)+' yazılamayan hata kaydı (bu başlangıçtan beri): '+errors.counts.rejected+' kuyruk dolu, '+errors.counts.timeouts+' zaman aşımı, '+errors.counts.failed+' yazma hatası'};
const checks = [...(host?.checks||[]).map(check=>fresh?check:{...check,state:'unknown',detail:'Güncel ölçüm bekleniyor'}),database,storage,mailCheck,contactCheck,passwordCheck,databaseCapacityCheck];
const backup = driveBackupStatus(host);
const software = await readSoftwareVersions(DATA_DIR,host,db.prepare('SELECT sqlite_version() version').get().version,{wait});
const state = overallState([software.state,...checks.map(check=>check.state),backup.state,fresh?resourceState(percent(host.disk.used,host.disk.total)):'unknown',fresh?resourceState(percent(host.memory.total-host.memory.available,host.memory.total)):'unknown']);
return {host,fresh,databaseSize,checks,backup,state,software};
}
