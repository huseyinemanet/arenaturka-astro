import {DatabaseSync} from 'node:sqlite';
import {createHash} from 'node:crypto';
import {join} from 'node:path';
import {mkdir,statfs,stat} from 'node:fs/promises';
import {createReadStream} from 'node:fs';
export const MAX_PACKAGE=500*1024*1024,UPLOAD_CHUNK=4*1024*1024,FILE_CHUNK=256*1024,MAX_RECORD=2*1024*1024;
export const transferRoot=directory=>join(directory,'content-transfers');
export function transferPath(directory,id,name='package.arena'){if(!/^[a-f0-9]{32}$/.test(id)||!['package.arena','snapshot.sqlite','chunk','media'].includes(name)&&!/^upload-[0-9]+-[a-f0-9]{64}$/.test(name))throw new Error('Geçersiz aktarım yolu.');return join(transferRoot(directory),id,name);}
export const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
export const safeName=name=>typeof name==='string'&&name.length>0&&name.length<=240&&name!=='.'&&name!=='..'&&!/[\\/\x00-\x1f]/.test(name);
export const formatBytes=bytes=>new Intl.NumberFormat('tr-TR',{maximumFractionDigits:1}).format(bytes/1024/1024)+' MB';
export async function ensureSpace(directory,needed){await mkdir(transferRoot(directory),{recursive:true,mode:0o700});const s=await statfs(transferRoot(directory));if(s.bavail*s.bsize<needed+64*1024*1024)throw new Error('Aktarım için yeterli disk alanı yok.');return s.bavail*s.bsize;}
export async function fileHash(path){const h=createHash('sha256');for await(const chunk of createReadStream(path))h.update(chunk);return h.digest('hex');}
export const PACKAGE_TABLES=[
 'CREATE TABLE manifest(key TEXT PRIMARY KEY,value TEXT NOT NULL)',
 'CREATE TABLE records(seq INTEGER PRIMARY KEY,kind TEXT NOT NULL,source_id TEXT NOT NULL,payload TEXT NOT NULL,sha TEXT NOT NULL)',
 'CREATE TABLE files(name TEXT PRIMARY KEY,size INTEGER NOT NULL,sha TEXT NOT NULL)',
 'CREATE TABLE chunks(name TEXT NOT NULL,pos INTEGER NOT NULL,data BLOB NOT NULL,sha TEXT NOT NULL,PRIMARY KEY(name,pos))'
];
export function createPackage(path,manifest){const db=new DatabaseSync(path);db.exec('PRAGMA journal_mode=DELETE;PRAGMA synchronous=FULL;');for(const sql of PACKAGE_TABLES)db.exec(sql);db.prepare('INSERT INTO manifest VALUES(?,?)').run('package',JSON.stringify(manifest));return db;}
export function openPackage(path){
 const db=new DatabaseSync(path,{readOnly:true,enableForeignKeyConstraints:false,allowExtension:false});
 try{
  db.exec('PRAGMA trusted_schema=OFF;PRAGMA query_only=ON;');
  const schema=db.prepare("SELECT type,sql FROM sqlite_schema WHERE name NOT LIKE 'sqlite_%' ORDER BY name").all();
  if(schema.length!==4||schema.some(row=>row.type!=='table'||!PACKAGE_TABLES.includes(row.sql)))throw new Error('Desteklenmeyen paket yapısı.');
  const row=db.prepare("SELECT value FROM manifest WHERE key='package' AND length(value)<16384").get();
  const manifest=JSON.parse(row?.value||'null');
  if(manifest?.format!=='arenaturka-content-v2'||!/^[a-f0-9]{32}$/.test(manifest.id)||!Array.isArray(manifest.kinds)||manifest.kinds.some(k=>!KINDS.includes(k)))throw new Error('Bu dosya desteklenen bir ArenaTurka paketi değil.');
  return {db,manifest};
 }catch(error){db.close();throw error;}
}
export const KINDS=['categories','tags','media','albums','posts','pages'];
export function readRecord(db,seq){
 const row=db.prepare('SELECT seq,kind,source_id,length(CAST(payload AS BLOB)) bytes FROM records WHERE seq=?').get(seq);if(!row)return null;
 if(row.bytes>MAX_RECORD||!KINDS.includes(row.kind)||row.source_id.length>100)throw new Error('Paket kaydı geçersiz veya çok büyük.');
 const data=db.prepare('SELECT payload,sha FROM records WHERE seq=?').get(seq);if(hash(data.payload)!==data.sha)throw new Error('Paket bütünlüğü doğrulanamadı.');
 const payload=JSON.parse(data.payload);if(!payload||typeof payload!=='object'||Array.isArray(payload))throw new Error('Geçersiz kayıt.');return {...row,payload};
}
export async function packageSize(path){const size=(await stat(path)).size;if(size>MAX_PACKAGE)throw new Error('Paket 500 MB sınırını aşıyor. Görselleri hariç tutarak yeniden deneyin.');return size;}
