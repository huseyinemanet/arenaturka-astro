import test from 'node:test';
import assert from 'node:assert/strict';
import {inspectClientGraph,runtimeImports} from './helpers/client-graph';

test('Hydrated components, browser scripts and shared contracts do not reach server dependencies',()=>{
 const graph=inspectClientGraph('src');
 assert(graph.roots.includes('components/HeaderMemberMenu.tsx'));
 assert(graph.roots.includes('components/CommentComposer.tsx'),'Include delayed dynamic imports');
 assert(graph.modules.includes('lib/media-picker-model.ts'),'Follow imports transitively');
 assert(graph.modules.includes('lib/control-attributes.ts'),'Browser producers share only framework-neutral control attributes');
 assert(!graph.modules.includes('lib/producer-attributes.ts'),'URL and navigation producers remain server-side');
 assert.deepEqual(graph.violations,[]);
});

test('Boundary inspection retains dynamic/runtime exports and ignores type-only imports',()=>{
 const imports=runtimeImports("import type {Row} from './db.mjs'; import {type Model,run} from './mixed'; export {load} from './other'; export type {Session} from './member-auth'; void import('./lazy'); run();",'fixture.ts');
 assert.deepEqual(imports,['./mixed','./other','./lazy']);
});
