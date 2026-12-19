import test from 'node:test';
import assert from 'node:assert/strict';
import { optimize } from 'svgo';

test('SVGO applies nested CSS selectors through the patched css-what dependency',()=>{
 const input='<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20"><style>g > .sample { fill: red; } </style><g><path class="sample" d="M0 0h5v5z"/></g></svg>';
 const svg=optimize(input,{multipass:true}).data;
 assert.match(svg,/fill[:=]"?red/);
 assert.doesNotMatch(svg,/<style/);
 assert.match(svg,/viewBox="0 0 20 20"/);
 assert.equal(optimize(svg,{multipass:true}).data,svg);
});
