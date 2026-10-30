import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import * as flags from 'nucleo-flags';
import {mkdirSync,writeFileSync} from 'node:fs';
const dir=new URL('../public/analytics-flags/',import.meta.url);mkdirSync(dir,{recursive:true});
const names=[];
for(const [name,Component] of Object.entries(flags)){
 if(name==='Icon'||!name.startsWith('Icon'))continue;
 const slug=name.slice(4).replace(/([a-z])([A-Z])/g,'$1-$2').toLowerCase();
 names.push(slug);writeFileSync(new URL(slug+'.svg',dir),renderToStaticMarkup(React.createElement(Component,{'aria-hidden':true})));
}
writeFileSync(new URL('../src/lib/analytics-flags.json',import.meta.url),JSON.stringify(names.sort())+'\n');
