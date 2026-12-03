import test from 'node:test';
import assert from 'node:assert/strict';
import {readdirSync,readFileSync,statSync} from 'node:fs';
import {join,relative} from 'node:path';

// Guards for rules from AGENTS.md that must not depend on reviewer discipline.
const root=new URL('..',import.meta.url).pathname;
const src=join(root,'src');
const exts=/\.(ts|mjs|astro)$/;

function files(dir){
 const out=[];
 for(const name of readdirSync(dir)){
  const path=join(dir,name);
  if(statSync(path).isDirectory())out.push(...files(path));
  else if(exts.test(name))out.push(path);
 }
 return out;
}
const sources=files(src).map(path=>({path,rel:relative(root,path),text:readFileSync(path,'utf8')}));

test('schema changes (DDL) live only in numbered migrations',()=>{
 // content-package.mjs builds its own throwaway package database, not the site schema.
 // schema-migrations.mjs is the migration runner and owns its ledger table.
 const allowed=['src/lib/content-package.mjs','src/lib/schema-migrations.mjs'];
 const ddl=/\b(CREATE|ALTER|DROP)\s+(TABLE|INDEX|TRIGGER|VIEW)\b/i;
 const offenders=sources
  .filter(f=>!f.rel.startsWith('src/lib/migrations/')&&!allowed.includes(f.rel)&&ddl.test(f.text))
  .map(f=>f.rel);
 assert.deepEqual(offenders,[],'Add a new numbered migration instead of DDL at import/request time.');
});

test('site text never uses circumflex-accented letters',()=>{
 // Functional identifiers and the validator itself are exempt.
 const allowed=['src/pages/api/newsroom/game-profile.ts'];
 const offenders=sources
  .filter(f=>!f.rel.startsWith('src/lib/migrations/')&&!allowed.includes(f.rel)&&/[âêîôûÂÊÎÔÛ]/.test(f.text))
  .map(f=>f.rel);
 assert.deepEqual(offenders,[],'Use plain a, i, u instead (docs/WRITING_STYLE.md).');
});

test('web database connection keeps busy_timeout=0',()=>{
 const db=readFileSync(join(src,'lib/db.mjs'),'utf8');
 assert.match(db,/PRAGMA busy_timeout=0/);
});
