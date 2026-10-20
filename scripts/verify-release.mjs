import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';

// Never let tests, Astro checks or build-time imports open the live database.
const data=mkdtempSync(join(tmpdir(),'arenaturka-release-gates-'));
try {
 for(const args of [['test'],['run','typecheck'],['run','build:production']]) {
  console.log(`\nRelease gate: npm ${args.join(' ')}`);
  const result=spawnSync('npm',args,{stdio:'inherit',env:{...process.env,DATA_DIR:data}});
  if(result.error)throw result.error;
  if(result.status!==0)throw new Error(`Release gate failed: npm ${args.join(' ')} (${result.signal||result.status})`);
 }
} finally {
 rmSync(data,{recursive:true,force:true});
}
