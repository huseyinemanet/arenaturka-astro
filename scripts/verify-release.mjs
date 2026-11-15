import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';

// Never let tests, Astro checks or build-time imports open the live database.
const data=mkdtempSync(join(tmpdir(),'arenaturka-release-gates-'));
try {
 const timings=[];
 for(const args of [['test'],['run','typecheck'],['run','build:production']]) {
  console.log(`\nRelease gate: npm ${args.join(' ')}`);
  const started=performance.now();
  const result=spawnSync('npm',args,{stdio:'inherit',env:{...process.env,DATA_DIR:data}});
  timings.push(`${args.join(' ')}=${((performance.now()-started)/1000).toFixed(1)}s`);
  console.log(`RELEASE_GATE_TIMING ${timings.at(-1)}`);
  if(result.error)throw result.error;
  if(result.status!==0)throw new Error(`Release gate failed: npm ${args.join(' ')} (${result.signal||result.status})`);
 }
} finally {
 rmSync(data,{recursive:true,force:true});
}
