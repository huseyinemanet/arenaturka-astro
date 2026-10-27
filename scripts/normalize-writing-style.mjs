import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {writingText,writingMarkup} from '../src/lib/writing-style.mjs';
const fields={posts:['title','content','excerpt','search_text'],pages:['title','content'],comments:['content'],guest_comments:['content'],categories:['name','description'],tags:['name'],media:['title','alt','caption','description'],media_albums:['title','description'],polls:['question'],poll_options:['label']};
const quote=s=>'"'+s.replaceAll('"','""')+'"';
export function normalizeStoredWriting(db,{apply=false,includeOriginals=false}={}){
 const changes=[],originals=[];
 if(apply)db.exec('BEGIN IMMEDIATE');
 try{
  for(const [table,names]of Object.entries(fields)){
   const columns=new Set(db.prepare('PRAGMA table_info('+quote(table)+')').all().map(c=>c.name));
   for(const column of names){
    if(!columns.has(column))continue;
    let count=0;
    for(const row of db.prepare('SELECT rowid AS id,'+quote(column)+' AS value FROM '+quote(table)+' WHERE '+quote(column)+' IS NOT NULL').all()){
     const next=column==='content'?writingMarkup(row.value):writingText(row.value);
     if(next===row.value)continue;
     if(includeOriginals)originals.push({table,column,id:row.id,value:row.value});
     if(apply&&Number(db.prepare('UPDATE '+quote(table)+' SET '+quote(column)+'=? WHERE rowid=? AND '+quote(column)+'=?').run(next,row.id,row.value).changes)!==1)throw Error('Concurrent content change');
     count++;
    }
    if(count)changes.push({table,column,rows:count});
   }
  }
  const publicSettings=['site_title','home_title','site_description','copyright_name','footer_note'];
  if(db.prepare("SELECT 1 FROM sqlite_master WHERE name='settings'").get())for(const key of publicSettings){
   const row=db.prepare('SELECT value FROM settings WHERE key=?').get(key);if(!row)continue;
   const next=writingText(row.value);if(next===row.value)continue;
   if(includeOriginals)originals.push({table:'settings',key,value:row.value});
   if(apply)db.prepare('UPDATE settings SET value=? WHERE key=? AND value=?').run(next,key,row.value);
   changes.push({table:'settings',column:key,rows:1});
  }
  if(apply)db.exec('COMMIT');
  return {mode:apply?'applied':'preview',changes,...(includeOriginals?{originals}:{})};
 }catch(error){if(apply)db.exec('ROLLBACK');throw error;}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
 const {db}=await import('../src/lib/db.mjs');
 try{console.log(JSON.stringify(normalizeStoredWriting(db,{apply:process.argv.includes('--apply'),includeOriginals:process.argv.includes('--include-originals')})));}finally{db.close();}
}
