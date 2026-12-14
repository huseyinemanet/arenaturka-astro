import {readdirSync,readFileSync,existsSync} from 'node:fs';
import {resolve,relative} from 'node:path';
import {pathToFileURL} from 'node:url';
// The only public subdomains in deployment inputs are the www redirect and R2 media CDN.
// Archives, old build output and private diagnostic exports are not build inputs.
export function checkCurrentOrigin(root=process.cwd()){
 const violations=[];
 function check(path){
  const text=readFileSync(path,'utf8');
  const hosts=[...new Set([...text.matchAll(/\b(?:[a-z0-9-]+\.)+arenaturka\.com\b/gi)].map(match=>match[0].toLowerCase()))].filter(host=>!['www.arenaturka.com','media.arenaturka.com'].includes(host));
  if(hosts.length)violations.push({path:relative(root,path),hosts});
 }
 function walk(path){for(const entry of readdirSync(path,{withFileTypes:true})){const target=resolve(path,entry.name);if(entry.isDirectory())walk(target);else if(/\.(?:mjs|cjs|js|ts|tsx|astro|json|html|css|svg|txt|xml|md|conf|yaml)$/.test(entry.name))check(target);}}
 for(const folder of ['src','public','scripts'])if(existsSync(resolve(root,folder)))walk(resolve(root,folder));
 for(const file of ['astro.config.mjs','nginx.conf','compose.yaml','package.json','Dockerfile','Dockerfile.release'])if(existsSync(resolve(root,file)))check(resolve(root,file));
 if(violations.length)throw Error('Retired site subdomain in deployment inputs: '+JSON.stringify(violations));
 return {sourceOrigin:'https://arenaturka.com',retiredReferences:0};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href)console.log(JSON.stringify(checkCurrentOrigin()));
