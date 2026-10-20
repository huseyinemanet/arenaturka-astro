import {createHash} from 'node:crypto';
import {db,one,all,run} from './db.mjs';
import {mediaAliases} from './media-propagation.mjs';
import {mediaReferenceKey} from './asset-identity.mjs';
export const mediaSnapshot=row=>Object.fromEntries(['title','alt','caption','description'].map(key=>[key,row[key]]));
export const mediaCounter=id=>Number(one('SELECT version FROM media_versions WHERE media_id=? AND deleted=0',id)?.version||0);
// An edit to any alias or a newly queued operation invalidates every open alias editor.
export function mediaVersion(id){
 const media=one('SELECT * FROM media WHERE id=?',id);if(!media)return '';
 const library=all('SELECT m.id,m.filename,m.original_url,m.cloudinary_url,v.version,coalesce(j.job_id,0) job_id FROM media m JOIN media_versions v ON v.media_id=m.id LEFT JOIN media_metadata_versions j ON j.media_id=m.id ORDER BY m.id');
 const keys=mediaAliases(media,library);
 const versions=library.filter(row=>['/media/'+row.filename,row.original_url,row.cloudinary_url].filter(Boolean).some(url=>keys.has(mediaReferenceKey(url)))).map(row=>[row.id,row.version,row.job_id]);
 return createHash('sha256').update(JSON.stringify([id,versions])).digest('hex');
}
export const mediaConflict=()=>({error:'Bu görsel veya aynı dosyanın başka kaydı değişti. Yazdıkların korunuyor. Güncel kaydı yeni sekmede açıp karşılaştır.',status:409,conflict:true});
/** @returns {{media_id:number,version:number,snapshot:{title:string,alt:string,caption:string,description:string},actor:string,operation:string,changed_at:number}[]} */
export function mediaHistory(id){return all('SELECT * FROM media_revisions WHERE media_id=? ORDER BY version DESC LIMIT 50',id).map(row=>({...row,snapshot:JSON.parse(row.snapshot)}));}
export function mediaContext(actor,operation,write){
 run('INSERT INTO media_write_context VALUES(1,?,?)',String(actor||'system').slice(0,150),operation);
 try{return write();}finally{run('DELETE FROM media_write_context');}
}
export function recordMediaChange(database,jobId,kind,id,before,version){
 database.prepare('INSERT OR IGNORE INTO media_job_changes(job_id,kind,entity_id,before_snapshot,after_version) VALUES(?,?,?,?,?)').run(jobId,kind,id,JSON.stringify(before),version);
}
export function pruneMediaReceipts(id){
 run("DELETE FROM media_job_changes WHERE job_id IN (SELECT id FROM background_jobs WHERE resource_id=? AND kind='media' AND status IN ('succeeded','failed') AND id NOT IN (SELECT json_extract(payload,'$.sourceJob') FROM background_jobs WHERE operation='rollback' AND status IN ('queued','running')) AND id NOT IN (SELECT id FROM background_jobs WHERE resource_id=? AND kind='media' ORDER BY id DESC LIMIT 50))",id,id);
}

// Rendered fields and their guard must come from one SQLite read snapshot.
/** @returns {{media:import('./db-types').MediaRow,version:string}|null} */
export function loadVersionedMedia(id){
 if(!Number.isSafeInteger(id)||id<1)return null;
 db.exec('BEGIN');
 try{const media=/** @type {import('./db-types').MediaRow|undefined} */(one('SELECT * FROM media WHERE id=?',id));const result=media?{media,version:mediaVersion(id)}:null;db.exec('COMMIT');return result;}
 catch(error){db.exec('ROLLBACK');throw error;}
}
