export function optimizationSnapshot(db){
 const value=name=>Number(db.prepare('PRAGMA '+name).get()[name]);
 const pageSize=value('page_size'),pages=value('page_count');
 return {bytes:pageSize*pages,pageSize,pages,freePages:value('freelist_count'),autoVacuum:value('auto_vacuum')};
}
const size=bytes=>`${(bytes/1048576).toLocaleString('tr-TR',{minimumFractionDigits:2,maximumFractionDigits:2})} MiB (${bytes.toLocaleString('tr-TR')} bayt)`;
export function optimizationResult(result,after){
 const before=result.before,reclaimedBytes=result.reclaimedBytes||0;
 return {...result,after,reclaimedBytes,incrementalVacuum:after.autoVacuum===2,details:[
  `Önceki veritabanı boyutu: ${size(before.bytes)}`,
  `Sonraki veritabanı boyutu: ${size(after.bytes)}`,
  `Geri kazanılan alan: ${size(reclaimedBytes)}`,
  'Boyutlar veritabanı sayfalarına göredir; geçici WAL/SHM dosyaları dahil değildir. Eşzamanlı kayıtlar boyut farkını etkileyebilir.',
  after.autoVacuum===2?`Kalan kullanılabilir boş alan: ${size(after.freePages*after.pageSize)}. ${after.freePages?'Sonraki çalıştırmada işleme devam edilebilir.':'Boş sayfa kalmadı.'}`:'Aşamalı alan geri kazanımı etkin değil; ayrı bakım gerekir.',
  'Sorgu istatistikleri kontrol edildi; gerekli görülenler güncellendi. Mevcut kayıtlar korunur.',
 ]};
}
