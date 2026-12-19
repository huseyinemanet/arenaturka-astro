import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';

test('technical report allowlists configuration, distinguishes stale host measurements and handles optional tables',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'arena-health-'));
 process.env.DATA_DIR=dir;
 process.env.CLOUDINARY_CLOUD_NAME='dr0lghkx2';
 process.env.CLOUDINARY_API_KEY='private-api-key-marker';
 process.env.CLOUDINARY_API_SECRET='private-api-secret-marker';
 process.env.GOOGLE_OAUTH_CLIENT_ID='private-client-marker';
 process.env.GOOGLE_OAUTH_CLIENT_SECRET='private-google-secret-marker';
 process.env.UNRELATED_SECRET='unrelated-private-marker';
 const {db}=await import('../src/lib/db.mjs');
 const {readSiteHealthInfo,siteHealthReport}=await import('../src/lib/site-health-info.mjs');
 try {
  db.prepare('INSERT INTO settings VALUES(?,?)').run('unrelated_private_setting','private-setting-marker');
  let info=await readSiteHealthInfo();
  assert.equal(info.sections.find(s=>s.id==='host').rows.find(([key])=>key==='Ölçüm durumu')[1],'Ölçüm alınamadı');
  assert.match(siteHealthReport(info),/Medya deposu: Cloudinary yapılandırıldı/);
  assert.match(siteHealthReport(info),/Hızlı bütünlük kontrolü: ok/);
  assert.match(siteHealthReport(info),/Veri dizini: .*Okunabilir: Evet/);
  for(const secret of ['private-api-key-marker','private-api-secret-marker','private-client-marker','private-google-secret-marker','unrelated-private-marker','private-setting-marker'])assert.ok(!siteHealthReport(info).includes(secret));
  db.exec('DROP TABLE member_groups');
  await writeFile(join(dir,'technical-status.json'),JSON.stringify({schema:1,collectedAt:'2020-01-01T00:00:00Z',disk:{total:100,used:40,free:60},memory:{total:100,available:70},cpuCount:2,uptimeSeconds:20,load1:0,checks:[{label:'Nginx',state:'ok',detail:'Çalışıyor'}],software:[],backup:{state:'ok',detail:'Başarılı'}}));
  info=await readSiteHealthInfo();
  assert.match(siteHealthReport(info),/Nginx: Sağlıklı · Çalışıyor \(eski ölçüm\)/);
  assert.match(siteHealthReport(info),/Üye grupları: Tablo mevcut değil/);
 } finally {db.close();await rm(dir,{recursive:true,force:true});}
});

test('dashboard integrity probe returns pending, then shares the read-only check with detailed views',async()=>{
 const {databaseIntegrity}=await import('../src/lib/database-integrity.mjs');
 const {DatabaseSync}=await import('node:sqlite');
 const dir=await mkdtemp(join(tmpdir(),'arena-check-'));
 try{
  const db=new DatabaseSync(join(dir,'arena.sqlite'));
  db.exec('CREATE TABLE sample(id INTEGER)');
  db.close();
  assert.equal(await databaseIntegrity(dir,{wait:false}),'unknown');
  assert.equal(await databaseIntegrity(dir),'ok');
  assert.equal(await databaseIntegrity(dir,{wait:false}),'ok');
  assert.equal(await databaseIntegrity(join(dir,'missing')),'unknown');
 }finally{await rm(dir,{recursive:true,force:true});}
});
