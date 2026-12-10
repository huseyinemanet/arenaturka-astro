import test from 'node:test';
import assert from 'node:assert/strict';
import {checkProductionBuild} from './check-production-build.mjs';
const valid={site:'https://arenaturka.com',checkOrigin:true,allowedDomains:[{hostname:'arenaturka.com',protocol:'https'}]};
const source=manifest=>'var _manifest = deserializeManifest('+JSON.stringify(manifest)+');';
test('production artifact accepts canonical origin with strict checks',()=>{
 assert.equal(checkProductionBuild(source(valid)).site,valid.site);
});
test('production artifact reads the Astro 7.5 manifest call with extra arguments and braces inside content',()=>{
 assert.equal(checkProductionBuild('var _manifest = deserializeManifest('+JSON.stringify({...valid,x:'a=>{b()})'})+', void 0, import.meta.url);\nvar next = 1;').site,valid.site);
});
test('production artifact rejects staging builds even when runtime environment is production',()=>{
 assert.throws(()=>checkProductionBuild(source({...valid,site:'https://preview.example.invalid',allowedDomains:[{hostname:'preview.example.invalid',protocol:'https'}]})));
});
test('production artifact rejects missing, disabled or broadened origin policy',()=>{
 for(const change of [{site:'http://arenaturka.com'},{checkOrigin:false},{allowedDomains:[]},{allowedDomains:[{hostname:'arenaturka.com',protocol:'http'}]},{allowedDomains:[{hostname:'arenaturka.com',protocol:'https',port:'4321'}]},{allowedDomains:[...valid.allowedDomains,{hostname:'evil.test',protocol:'https'}]}]){
  assert.throws(()=>checkProductionBuild(source({...valid,...change})));
 }
 assert.throws(()=>checkProductionBuild('incomplete build'));
});
