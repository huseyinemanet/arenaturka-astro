import type { APIRoute, GetStaticPaths } from 'astro';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';

export const prerender = true;
export const getStaticPaths = (()=>['always','never'].map(mode=>({params:{mode}}))) satisfies GetStaticPaths;

export const GET: APIRoute = ({params})=>{
 const layout=readFileSync(resolve('public/tema/layout.css'),'utf8');
 const css=layout.replace(/@font-face\s*\{([^}]+)\}/g,(_,declarations:string)=>{
  const rules=declarations.replace(/(?:^|;)\s*font-display\s*:[^;}]+/g,'');
  return `@font-face{${rules}${params.mode==='always'?';font-display:swap':''}}`;
 });
 return new Response(css,{headers:{'Content-Type':'text/css; charset=utf-8'}});
};
