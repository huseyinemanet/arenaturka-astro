import {readFileSync,readdirSync} from 'node:fs';
import {resolve} from 'node:path';
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';

export function migrationManifest(directory=resolve(process.cwd(),'src/lib/migrations')) {
  const manifest=JSON.parse(readFileSync(resolve(directory,'manifest.json'),'utf8'));
  if(manifest.format!==1||!Array.isArray(manifest.migrations)||!manifest.migrations.length)throw new Error('Invalid migration manifest');
  manifest.migrations.forEach((entry,index)=>{
    if(!Number.isSafeInteger(entry.minimumReaderVersion)||entry.minimumReaderVersion<1||entry.minimumReaderVersion>entry.version||entry.version!==index+1||!new RegExp(`^${String(entry.version).padStart(4,'0')}-[a-z0-9-]+\\.mjs$`).test(entry.name)||!/^[a-f0-9]{64}$/.test(entry.checksum))throw new Error('Invalid migration sequence');
    const actual=createHash('sha256').update(readFileSync(resolve(directory,entry.name))).digest('hex');
    if(actual!==entry.checksum)throw new Error(`Migration checksum mismatch: ${entry.name}`);
  });
  const registered=manifest.migrations.map(entry=>entry.name).sort();
  if(JSON.stringify(readdirSync(directory).filter(name=>name.endsWith('.mjs')).sort())!==JSON.stringify(registered))throw new Error('Unregistered migration file');
  return manifest.migrations;
}
function appliedMigrations(db,manifest) {
  const exists=db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='schema_migrations'").get();
  const applied=exists?db.prepare('SELECT version,name,checksum,minimum_reader_version FROM schema_migrations ORDER BY version').all():[];
  const version=Number(db.prepare('PRAGMA user_version').get().user_version);
  if(version!==applied.length)throw new Error('Schema version and migration ledger disagree');
  for(let index=0;index<applied.length;index++){
    const expected=manifest[index],actual=applied[index];
    if(actual.version!==index+1||!Number.isSafeInteger(actual.minimum_reader_version)||actual.minimum_reader_version<1||actual.minimum_reader_version>actual.version||actual.minimum_reader_version>manifest.length)throw new Error(`Unsupported migration reader requirement: ${actual.version}`);
    if(expected){
      if(actual.name!==expected.name||actual.checksum!==expected.checksum||actual.minimum_reader_version!==expected.minimumReaderVersion)throw new Error(`Unsupported or modified applied migration: ${actual.version}`);
    }else if(!new RegExp(`^${String(actual.version).padStart(4,'0')}-[a-z0-9-]+\\.mjs$`).test(actual.name)||!/^[a-f0-9]{64}$/.test(actual.checksum)){
      throw new Error(`Invalid future migration ledger entry: ${actual.version}`);
    }
  }
  return applied;
}
export function verifyMigrations(db,{directory}={}) {
  const manifest=migrationManifest(directory);
  const applied=appliedMigrations(db,manifest);
  if(applied.length<manifest.length)throw new Error('Database migrations must complete before application startup');
  return {version:applied.length,readerVersion:manifest.length,applied:0,migrations:manifest};
}
export async function migrate(db,{directory=resolve(process.cwd(),'src/lib/migrations')}={}) {
  const manifest=migrationManifest(directory);
  const modules=[];
  for(const entry of manifest){
    const module=await import(/* @vite-ignore */ `${pathToFileURL(resolve(directory,entry.name)).href}?checksum=${entry.checksum}`);
    if(typeof module.up!=='function'||module.up.constructor.name==='AsyncFunction')throw new Error(`Migration must export synchronous up(): ${entry.name}`);
    modules.push(module);
  }
  const timeout=db.prepare('PRAGMA busy_timeout').get().timeout;
  let locked=false;
  try{
    db.exec('PRAGMA busy_timeout=30000');
    // SQLite's write reservation is shared by every process opening this file.
    // The ledger is read only after acquiring it; all outstanding work is atomic.
    db.exec('BEGIN IMMEDIATE');locked=true;
    const applied=appliedMigrations(db,manifest);
    // A previous reader may run a newer schema only when every applied change
    // explicitly permits it. Never lower user_version or rerun older migrations.
    if(applied.length>manifest.length){db.exec('COMMIT');locked=false;return {version:applied.length,readerVersion:manifest.length,applied:0,migrations:manifest};}
    db.exec('CREATE TABLE IF NOT EXISTS schema_migrations (version INTEGER PRIMARY KEY, name TEXT NOT NULL, checksum TEXT NOT NULL, minimum_reader_version INTEGER NOT NULL, applied_at INTEGER NOT NULL)');
    const record=db.prepare('INSERT INTO schema_migrations(version,name,checksum,minimum_reader_version,applied_at) VALUES(?,?,?,?,?)');
    for(let index=applied.length;index<manifest.length;index++){
      const entry=manifest[index];
      const result=modules[index].up(db);
      if(result&&typeof result.then==='function')throw new Error(`Asynchronous migration is forbidden: ${entry.name}`);
      record.run(entry.version,entry.name,entry.checksum,entry.minimumReaderVersion,Date.now());
    }
    db.exec(`PRAGMA user_version=${manifest.length}`);
    db.exec('COMMIT');locked=false;
    return {version:manifest.length,applied:manifest.length-applied.length,migrations:manifest};
  }catch(error){if(locked)db.exec('ROLLBACK');throw error;}
  finally{db.exec(`PRAGMA busy_timeout=${Number(timeout)}`);}
}
