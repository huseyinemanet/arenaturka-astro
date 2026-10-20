import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';

const targetOrigin='https://arenaturka.com';
const editableFields={posts:['content','excerpt','cover'],pages:['content'],comments:['content'],guest_comments:['content'],categories:['description'],members:['bio','avatar_url'],media:['original_url','cloudinary_url','alt','caption','description'],settings:['value']};
const quote=value=>'"'+value.replaceAll('"','""')+'"';
const escape=value=>value.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
export function rebaseStoredHost(value,fromHost){
 if(!/^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$/i.test(fromHost)||['arenaturka.com','www.arenaturka.com'].includes(fromHost.toLowerCase()))throw Error('Supply a retired hostname without scheme, path or credentials');
 const host=escape(fromHost),boundary='(?=[:/\\\\?#\\s"\'<>]|$)';
 let result=String(value).replace(new RegExp('https?://'+host+'(?::[0-9]+)?'+boundary,'gi'),targetOrigin);
 // Preserve JSON-escaped slashes inside stored rich content.
 result=result.replace(new RegExp(escape('http:\\/\\/')+host+boundary,'gi'),targetOrigin.replaceAll('/','\\/'));
 result=result.replace(new RegExp('(?<![a-z0-9._-])'+host+'(?![a-z0-9._-])','gi'),'arenaturka.com');
 return result;
}
export function migrateStoredHost(db,fromHost,{apply=false,includeOriginals=false}={}){
 rebaseStoredHost('',fromHost);
 const changes=[],originals=[];
 if(apply)db.exec('BEGIN IMMEDIATE');
 try{
  for(const [table,fields]of Object.entries(editableFields)){
   const columns=new Set(db.prepare('PRAGMA table_info('+quote(table)+')').all().map(column=>column.name));
   for(const column of fields){
    if(!columns.has(column))continue;
    const rows=db.prepare('SELECT rowid AS migration_rowid,'+quote(column)+' AS value FROM '+quote(table)+' WHERE instr(lower('+quote(column)+'),?)>0').all(fromHost.toLowerCase());
    let changed=0;
    for(const row of rows){
     const value=rebaseStoredHost(row.value,fromHost);if(value===row.value)continue;
     if(includeOriginals)originals.push({table,column,rowid:row.migration_rowid,value:row.value});
     if(apply){
      const result=db.prepare('UPDATE '+quote(table)+' SET '+quote(column)+'=? WHERE rowid=? AND '+quote(column)+'=?').run(value,row.migration_rowid,row.value);
      if(Number(result.changes)!==1)throw Error('Concurrent editable-content change');
     }
     changed++;
    }
    if(changed)changes.push({table,column,rows:changed});
   }
  }
  if(apply)db.exec('COMMIT');
  return {mode:apply?'applied':'preview',changes,...(includeOriginals?{originals}:{} )};
 }catch(error){if(apply)db.exec('ROLLBACK');throw error;}
}
export async function runOriginMigration(){
 const args=process.argv.slice(2),index=args.indexOf('--from-host'),fromHost=index<0?'':args[index+1];
 if(!fromHost)throw Error('Required: --from-host HOST; preview is the default, add --apply to update editable content');
 if(process.env.SITE_ENV!=='production'||process.env.PUBLIC_SITE_URL!==targetOrigin)throw Error('Explicit production origin required');
 const {db}=await import('../src/lib/db.mjs');
 try{console.log(JSON.stringify(migrateStoredHost(db,fromHost,{apply:args.includes('--apply'),includeOriginals:args.includes('--include-originals')})));}finally{db.close();}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href)await runOriginMigration();
