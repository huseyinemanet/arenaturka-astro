import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {parseDocument} from 'htmlparser2';
import {findAll} from 'domutils';
import {icon} from '../src/lib/icons.mjs';
import templates from '../src/lib/theme-templates.json' with {type:'json'};
import catalog from '../src/lib/nucleo-icons.json' with {type:'json'};

test('Nucleo server icons preserve explicit sizing, currentColor and accessible labels',()=>{
 const decorative=icon('search',{size:18,className:'search-icon'});
 assert.match(decorative,/width="18"/);assert.match(decorative,/viewBox="0 0 12 12"/);assert.match(decorative,/aria-hidden="true"/);assert.match(decorative,/stroke="currentColor"/);assert.match(decorative,/stroke-width="1"/);
 const labelled=icon('search',{title:'Ara "<&',size:24});
 assert.match(labelled,/role="img"/);assert.match(labelled,/aria-label="Ara &quot;&lt;&amp;"/);assert.doesNotMatch(labelled,/aria-hidden/);
 assert.throws(()=>icon('missing'),/Unknown Nucleo icon/);
 assert.throws(()=>icon('search',{onclick:'bad()'}),/Invalid icon attribute/);
});

test('All responsive template UI icons use Nucleo and retain their original SVG geometry',()=>{
 let count=0;
 for(const variants of Object.values(templates))for(const parts of Object.values(variants))for(const html of Object.values(parts)){
  const nodes=findAll(n=>n.name==='svg',parseDocument(html).children);
  for(const svg of nodes){
   assert.notEqual(svg.attribs.viewbox,'0 0 256 256','legacy icon still present');
   const name=svg.attribs['data-nucleo'];if(!name)continue;
   count++;assert.ok(catalog[name]);
   const shapes=nodes=>findAll(n=>['path','circle','rect','line','polyline','polygon','ellipse'].includes(n.name),nodes).map(n=>n.attribs);
   assert.deepEqual(shapes(svg.children),shapes(parseDocument(catalog[name]).children),name+' artwork was altered');
  }
 }
 assert.equal(count,87);
});

test('Browser-generated loading and video icons also use original Nucleo assets',()=>{
 const js=['site.js','news-feed.js','video.js'].map(file=>readFileSync(new URL('../public/tema/'+file,import.meta.url),'utf8')).join('\n');
 assert.doesNotMatch(js,/const plus=\[\[|const ring=\[\[/);
 for(const name of ['loader','play'])assert.equal(readFileSync(new URL('../public/tema/icons/'+name+'.svg',import.meta.url),'utf8'),catalog[name]);
 const css=readFileSync(new URL('../public/tema/site.css',import.meta.url),'utf8');
 assert.match(css,/prefers-reduced-motion:reduce/);assert.match(css,/icons\/loader.svg/);assert.match(css,/icons\/play.svg/);
});
