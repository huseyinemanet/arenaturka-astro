import {readFileSync,readdirSync,existsSync,statSync} from 'node:fs';
import {resolve,dirname,relative} from 'node:path';
import ts from 'typescript';

export function runtimeImports(code:string,filename:string){
 const javascript=ts.transpileModule(code,{fileName:filename,compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.Preserve}}).outputText;
 const ast=ts.createSourceFile(filename,javascript,ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);
 const imports:string[]=[];
 function visit(node:ts.Node){
  if((ts.isImportDeclaration(node)||ts.isExportDeclaration(node))&&node.moduleSpecifier&&ts.isStringLiteral(node.moduleSpecifier))imports.push(node.moduleSpecifier.text);
  if(ts.isCallExpression(node)&&(node.expression.kind===ts.SyntaxKind.ImportKeyword||ts.isIdentifier(node.expression)&&node.expression.text==='require')&&node.arguments[0]&&ts.isStringLiteral(node.arguments[0]))imports.push(node.arguments[0].text);
  ts.forEachChild(node,visit);
 }
 visit(ast);return imports;
}

function files(directory:string):string[]{
 return readdirSync(directory,{withFileTypes:true}).flatMap(entry=>entry.isDirectory()?files(resolve(directory,entry.name)):[resolve(directory,entry.name)]);
}

export function inspectClientGraph(sourceRoot:string){
 sourceRoot=resolve(sourceRoot);
 const roots=new Set<string>(),visited=new Set<string>(),violations:string[]=[],external=new Set<string>();
 const resolveLocal=(specifier:string,parent:string)=>{
  const path=specifier.startsWith('@/')?resolve(sourceRoot,specifier.slice(2)):specifier.startsWith('.')?resolve(dirname(parent),specifier):specifier.startsWith('/tema/')?resolve(sourceRoot,'../public',specifier.slice(1).split('?')[0]):null;
  if(!path)return null;
  return [path,...['.ts','.tsx','.mjs','.js','.json'].map(extension=>path+extension)].find(file=>existsSync(file)&&statSync(file).isFile())||null;
 };
 const queueImport=(specifier:string,parent:string,queue:Set<string>)=>{
  if(specifier.startsWith('node:')||/^(?:fs|crypto|sqlite|path|child_process)(?:\/|$)/.test(specifier)||/^react-dom\/server(?:\/|$)/.test(specifier))violations.push(relative(sourceRoot,parent)+' -> '+specifier);
  const local=resolveLocal(specifier,parent);
  if(local)queue.add(local);else if(specifier.startsWith('.')||specifier.startsWith('@/'))violations.push('Unresolved local dependency: '+relative(sourceRoot,parent)+' -> '+specifier);else external.add(specifier);
 };
 for(const file of files(sourceRoot).filter(file=>file.endsWith('.astro'))){
  const source=readFileSync(file,'utf8'),frontmatter=source.match(/^---\r?\n([\s\S]*?)\r?\n---/)?.[1]||'';
  const ast=ts.createSourceFile(file+'.ts',frontmatter,ts.ScriptTarget.Latest,true);
  const imports=new Map<string,string>();
  for(const node of ast.statements)if(ts.isImportDeclaration(node)&&ts.isStringLiteral(node.moduleSpecifier)&&node.importClause?.name)imports.set(node.importClause.name.text,node.moduleSpecifier.text);
  for(const tag of source.matchAll(/<([A-Z]\w*)\b[^>]*\bclient:(?:load|idle|visible|only|media)\b/g)){
   const module=imports.get(tag[1]);if(module)queueImport(module,file,roots);else violations.push('Unresolved hydrated component: '+relative(sourceRoot,file)+' -> '+tag[1]);
  }
  for(const script of source.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/g)){
   const src=script[1].match(/\bsrc=["']([^"']+)["']/)?.[1];
   if(src)queueImport(src,file,roots);
   for(const dependency of runtimeImports(script[2],file+'.script.ts'))queueImport(dependency,file,roots);
  }
 }
 // These public contracts must also remain independently browser-safe.
 for(const name of ['asset-identity.mjs','media-view.mjs','control-variants.ts','control-primitives/input.ts','control-primitives/textarea.ts','control-primitives/label.ts','control-primitives/native-select.ts','render-models.ts'])roots.add(resolve(sourceRoot,'lib',name));
 const pending=[...roots];
 for(const file of pending){
  if(visited.has(file))continue;visited.add(file);
  if(/\/(?:db|core|theme|delete-media|media-propagation|media-metadata|member-auth|ui-controls)\.(?:mjs|tsx?)$/.test(file))violations.push('Server module reached by browser graph: '+relative(sourceRoot,file));
  if(!/\.(?:[cm]?js|tsx?)$/.test(file))continue;
  const dependencies=new Set<string>();
  for(const specifier of runtimeImports(readFileSync(file,'utf8'),file))queueImport(specifier,file,dependencies);
  pending.push(...dependencies);
 }
 return {roots:[...roots].map(file=>relative(sourceRoot,file)).sort(),modules:[...visited].map(file=>relative(sourceRoot,file)).sort(),external:[...external].sort(),violations};
}

