import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync,writeFileSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {checkCurrentOrigin} from './check-current-origin.mjs';

test('canonical host permits only the approved www and R2 media subdomains',()=>{
 const root=mkdtempSync(join(tmpdir(),'arena-origin-'));
 try{
  for(const folder of ['src','public','scripts'])mkdirSync(join(root,folder));
  writeFileSync(join(root,'src','asset.mjs'),"const hosts=['https://arenaturka.com','https://www.arenaturka.com','https://media.arenaturka.com/media/a.png'];");
  assert.deepEqual(checkCurrentOrigin(root),{sourceOrigin:'https://arenaturka.com',retiredReferences:0});
  const retired=['const retired=',String.fromCharCode(39)+'https://astro','.arenaturka.com'+String.fromCharCode(39)+';'].join('');
  writeFileSync(join(root,'src','asset.mjs'),retired);
  assert.throws(()=>checkCurrentOrigin(root),/Retired site subdomain/);
 }finally{rmSync(root,{recursive:true,force:true});}
});
