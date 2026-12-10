import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';

export function checkProductionBuild(source){
 const match=source.match(/deserializeManifest\((\{[^\n]+\})(?:, [^\n]*)?\);?(?:\n|$)/);
 if(!match)throw new Error('Built Astro manifest not found');
 const manifest=JSON.parse(match[1]),origin='https://arenaturka.com';
 if(manifest.site!==origin||manifest.checkOrigin!==true||manifest.allowedDomains?.length!==1||manifest.allowedDomains[0].hostname!=='arenaturka.com'||manifest.allowedDomains[0].protocol!=='https'||![undefined,'','443'].includes(manifest.allowedDomains[0].port)){
  throw new Error('Production build must use https://arenaturka.com with strict origin checking; rebuild with npm run build:production');
 }
 return {site:manifest.site,allowedDomains:manifest.allowedDomains,checkOrigin:manifest.checkOrigin};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
 console.log(JSON.stringify(checkProductionBuild(readFileSync(resolve(process.argv[2]||'dist/server/entry.mjs'),'utf8'))));
}
