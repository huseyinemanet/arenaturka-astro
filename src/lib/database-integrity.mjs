import {execFile} from 'node:child_process';
import {join} from 'node:path';
import {promisify} from 'node:util';

const execute = promisify(execFile);
const ttl = 5 * 60_000;
let last, pending;

// One database per web process. Never run a full scan on the HTTP event loop.
// Summary cards can render immediately. Detailed reports join the same check.
export async function databaseIntegrity(dir, {wait=true}={}) {
  const file = join(dir,'arena.sqlite');
  const age = Date.now() - last?.at;
  if (last?.file === file && age >= 0 && age < ttl) return last.state;
  if (pending && pending.file !== file) {
    await pending.result;
    return databaseIntegrity(dir,{wait});
  }
  if (!pending) {
    const result = execute(process.execPath,['scripts/check-database-integrity.mjs',file],
      {env:{},timeout:30_000,maxBuffer:4096})
      .then(({stdout})=>stdout === 'ok' ? 'ok' : 'error',()=> 'unknown')
      .then(state=>{
        if (state !== 'unknown') last = {file,state,at:Date.now()};
        return state;
      }).finally(()=>{pending=undefined;});
    pending = {file,result};
  }
  return wait ? pending.result : 'unknown';
}
