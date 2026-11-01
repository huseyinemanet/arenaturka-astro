import {randomUUID} from 'node:crypto';
import {collectOpportunities} from '../src/lib/opportunity-store.mjs';
import {searchConsoleService} from '../src/lib/search-console.mjs';
const owner=randomUUID();let stopped=false,timer;
async function tick(){
 try{await collectOpportunities({opportunityReport:async()=> (await searchConsoleService()).opportunityReport()},owner);}catch{console.error('SEO collector temporarily unavailable');}
 if(!stopped)timer=setTimeout(tick,60000);
}
for(const signal of ['SIGINT','SIGTERM'])process.on(signal,()=>{stopped=true;clearTimeout(timer);});
await tick();
