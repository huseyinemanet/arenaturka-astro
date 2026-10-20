import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {mkdir, readFile, writeFile} from 'node:fs/promises';
import {uiIcons, socialIcons, NUCLEO_STROKE_WIDTH} from '../src/lib/nucleo-manifest.mjs';
// The Social Media package has extensionless ESM imports, resolved by tsx at build time.
import * as social from 'nucleo-social-media';
const icons: Record<string,string> = {};
for (const [name, component] of Object.entries(uiIcons)) {
 const module = await import(`nucleo-ui-outline-12/components/${component}`);
 icons[name] = renderToStaticMarkup(React.createElement(module[component], {strokeWidth:NUCLEO_STROKE_WIDTH,'aria-hidden':true,focusable:false,'data-nucleo':name,'data-icon-family':'ui-outline-12'}));
}
for (const [name, component] of Object.entries(socialIcons)) {
 icons[name] = renderToStaticMarkup(React.createElement(social[component], {'aria-hidden':true,focusable:false,'data-nucleo':name,'data-icon-family':'social-media'}));
}
await writeFile(new URL('../src/lib/nucleo-icons.json',import.meta.url),JSON.stringify(icons,null,2)+'\n');
const dir=new URL('../public/tema/icons/',import.meta.url);
await mkdir(dir,{recursive:true});
for(const name of ['loader','play']) await writeFile(new URL(name+'.svg',dir),icons[name]);
console.log(`Generated ${Object.keys(icons).length} original Nucleo icons.`);

// Refresh imported responsive templates from the same catalog while preserving
// their container sizing, color and accessibility attributes.
const templatesURL=new URL('../src/lib/theme-templates.json',import.meta.url);
const refresh=value=>{
 if(typeof value==='string')return value.replace(/<svg\b([^>]*)>[\s\S]*?<\/svg>/g,(original,attrs)=>{
  const name=attrs.match(/data-nucleo="([^"]+)"/)?.[1];
  if(!name)return original;
  if(!icons[name])throw new Error('Unknown template Nucleo icon: '+name);
  return '<svg'+attrs+'>'+icons[name].replace(/^<svg[^>]*>|<\/svg>$/g,'')+'</svg>';
 });
 if(value&&typeof value==='object')return Object.fromEntries(Object.entries(value).map(([key,child])=>[key,refresh(child)]));
 return value;
};
await writeFile(templatesURL,JSON.stringify(refresh(JSON.parse(await readFile(templatesURL,'utf8'))),null,2)+'\n');
