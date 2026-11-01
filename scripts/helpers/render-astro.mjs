import {readFile,writeFile,mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import ts from 'typescript';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {existsSync} from 'node:fs';
import {transform} from '@astrojs/compiler-rs';
import {experimental_AstroContainer} from 'astro/container';

// Compile actual .astro sources with this checkout's installed compiler. The
// container exercises SSR without adding test routes or touching application data.
export async function astroRenderer(){
 const directory=await mkdtemp(join(tmpdir(),'arena-astro-controls-'));
 const compiled=new Map();
 const container=await experimental_AstroContainer.create();
 // Render the actual React components and preserve Astro's trusted SSR slots.
 // Browser tests exercise hydration; these contracts check the resulting markup.
 container.addServerRenderer({name:'@astrojs/react',renderer:{
  name:'@astrojs/react',
  check:Component=>typeof Component==='function',
  renderToStaticMarkup:async(Component,props,slots)=>{
   const slotProps={};
   for(const [name,value] of Object.entries(slots||{})){
    const key=name==='default'?'children':name.replace(/[-_]([a-z])/g,(_,letter)=>letter.toUpperCase());
    slotProps[key]=React.createElement('astro-slot',{name:name==='default'?undefined:name,dangerouslySetInnerHTML:{__html:String(value)}});
   }
   return {html:renderToStaticMarkup(React.createElement(Component,{...props,...slotProps}))};
  },
 }});
 container.addClientRenderer({name:'@astrojs/react',entrypoint:'@astrojs/react/client.js'});
 async function compile(filename){
  filename=resolve(filename);
  if(compiled.has(filename))return compiled.get(filename);
  const destination=pathToFileURL(join(directory,compiled.size+'.mjs')).href;
  compiled.set(filename,destination);
  const output=transform(await readFile(filename,'utf8'),{filename,internalURL:'astro/compiler-runtime',resultScopedSlot:true,resolvePath:specifier=>specifier});
  let code=ts.transpileModule(output.code,{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText;
  const ast=ts.createSourceFile(filename+'.mjs',code,ts.ScriptTarget.Latest,true,ts.ScriptKind.JS);
  const patches=[];
  for(const statement of ast.statements){
   if(!ts.isImportDeclaration(statement)||!ts.isStringLiteral(statement.moduleSpecifier))continue;
   const source=statement.moduleSpecifier.text;
   // Node contract renders exercise markup; production Vite builds and browser
   // comparisons verify styles. Vite's virtual CSS imports cannot execute here.
   if(/\?astro&type=style(?:&|$)/.test(source)||source.endsWith('.css')){patches.push([statement.getStart(ast),statement.getEnd(),'']);continue;}
   let target;
   if(source.startsWith('.')){
    const local=resolve(dirname(filename),source);
    const resolved=source.match(/\.[a-z]+$/i)?local:[local+'.ts',local+'.tsx',local+'.mjs',local+'.js',join(local,'index.ts')].find(existsSync);
    if(!resolved)throw new Error('Unresolved test import: '+source+' from '+filename);
    target=source.endsWith('.astro')?await compile(local):pathToFileURL(resolved).href;
   }else target=import.meta.resolve(source);
   patches.push([statement.moduleSpecifier.getStart(ast),statement.moduleSpecifier.getEnd(),JSON.stringify(target)]);
  }
  for(const [start,end,replacement] of patches.sort((a,b)=>b[0]-a[0]))code=code.slice(0,start)+replacement+code.slice(end);
  await writeFile(new URL(destination),code);
  return destination;
 }
 return {
  async render(filename,props={},slots={},options={}){
   const {default:Component}=await import(await compile(filename));
   return container.renderToString(Component,{props,slots,...options});
  },
  close:()=>rm(directory,{recursive:true,force:true}),
 };
}
