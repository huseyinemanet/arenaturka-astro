import {writeFileSync,renameSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import {collectOpportunities} from '../src/lib/opportunity-store.mjs';
import {searchConsoleService} from '../src/lib/search-console.mjs';
const owner=randomUUID();let stopped=false,timer;
async function tick(){
 const at=Date.now();
 try{await collectOpportunities({opportunityReport:async()=> (await searchConsoleService()).opportunityReport()},owner,at);
  if(process.env.ARENA_ROLE==='seo'){
   writeFileSync('/tmp/seo-health.tmp',JSON.stringify({pid:process.pid,at}),{mode:0o600});
   renameSync('/tmp/seo-health.tmp','/tmp/seo-health.json');
  }
 }catch{console.error('SEO collector temporarily unavailable');}
 if(!stopped)timer=setTimeout(tick,60000);
}
for(const signal of ['SIGINT','SIGTERM'])process.on(signal,()=>{stopped=true;clearTimeout(timer);});
await tick();
