import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {parseDocument} from 'htmlparser2';
import {findAll} from 'domutils';
test('Native modal surface and content slot are applied only to the outer dialog',()=>{
 for(const name of ['MediaPicker']){
  const source=readFileSync(new URL('../src/components/'+name+'.astro',import.meta.url),'utf8');
  const doc=parseDocument(source.slice(source.indexOf('<dialog'),source.indexOf('</dialog>')+9));
  const surfaces=findAll(n=>n.attribs?.class?.split(/\s+/).includes('ui-native-dialog')||n.attribs?.['data-slot']==='dialog-content',doc.children);
  assert.equal(surfaces.length,1,name);assert.equal(surfaces[0].name,'dialog');
  assert.equal(findAll(n=>n.attribs?.['data-slot']==='dialog-header',doc.children).length,1,name+' header');
  assert.equal(findAll(n=>n.attribs?.['data-slot']==='dialog-footer',doc.children).length,1,name+' footer');
 }
});
