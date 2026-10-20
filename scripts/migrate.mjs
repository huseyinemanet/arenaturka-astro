import {DatabaseSync} from 'node:sqlite';
import {mkdirSync} from 'node:fs';
import {resolve} from 'node:path';
import {migrate,verifyMigrations} from '../src/lib/schema-migrations.mjs';
const dataDir=resolve(process.env.DATA_DIR||'data');
const check=process.argv.includes('--check');
if(!check)mkdirSync(dataDir,{recursive:true});
const db=new DatabaseSync(resolve(dataDir,'arena.sqlite'),{readOnly:check});
try{
  if(!check)db.exec('PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=30000;');
  console.log(JSON.stringify(check?verifyMigrations(db):await migrate(db)));
}finally{db.close();}
