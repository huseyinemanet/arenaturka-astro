import {readFile,readdir} from 'node:fs/promises';
import {resolve,join} from 'node:path';
const budgets=JSON.parse(await readFile(new URL('./performance-budgets.json',import.meta.url),'utf8'));
const directory=process.argv[2];
if(!directory)throw new Error('Usage: npm run performance:check -- /absolute/path/to/lighthouse-reports [--strict-cwv]');
const files=(await readdir(resolve(directory))).filter(name=>name.endsWith('.lighthouse.json'));
let failures=0;const seen=new Set();
for(const file of files){
 const match=file.match(/^(home|article|archive)-(mobile|desktop)\.lighthouse\.json$/);if(!match)continue;
 const [,type,device]=match,report=JSON.parse(await readFile(join(directory,file),'utf8'));
 if(report.runtimeError)throw new Error(`${file}: ${report.runtimeError.message}`);
 if(report.configSettings.formFactor!==device)throw new Error(`${file}: incorrect Lighthouse device configuration`);
 seen.add(type+'-'+device);
 const audits=report.audits,requests=audits['network-requests'].details.items;
 const sum=type=>requests.filter(r=>r.resourceType===type).reduce((sum,r)=>sum+(r.resourceSize||0),0);
 const values={totalBytes:audits['total-byte-weight'].numericValue,scriptBytes:sum('Script'),cssBytes:sum('Stylesheet'),requests:requests.length,cls:audits['cumulative-layout-shift'].numericValue};
 for(const [key,max] of Object.entries(budgets[type]))if(!Number.isFinite(values[key])||values[key]>max){console.error(`FAIL ${file} ${key}: ${values[key]} > ${max}`);failures++;}
 const lcp=audits['largest-contentful-paint'].numericValue,ttfb=audits['server-response-time'].numericValue;
 if(lcp>2500||ttfb>800){console.warn(`CWV goal outstanding ${file}: lab LCP ${Math.round(lcp)} ms, origin response ${Math.round(ttfb)} ms`);if(process.argv.includes('--strict-cwv'))failures++;}
 console.log(`${type}/${device}: ${JSON.stringify(values)}`);
}
for(const type of Object.keys(budgets))for(const device of ['mobile','desktop'])if(!seen.has(type+'-'+device)){console.error(`Missing ${type}/${device} report`);failures++;}
if(failures)process.exitCode=1;
else console.log('All transfer, JavaScript, CSS, request-count and CLS regression budgets passed. Lab timings are reported separately; INP requires field data.');
