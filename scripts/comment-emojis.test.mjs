import {test} from 'node:test';
import assert from 'node:assert/strict';
import {renderCommentEmojis} from '../src/lib/comment-emojis.mjs';
import emojis from '../src/lib/comment-emojis.json' with {type:'json'};
test('all source smileys render, preserving Unicode and safe text',()=>{
 for(const emoji of emojis){const html=emoji.code.replaceAll('&','&amp;').replaceAll('>','&gt;');assert.ok(renderCommentEmojis('<p>'+html+'</p>').includes('/'+emoji.file+'.svg'),emoji.code);}
 const output=renderCommentEmojis('<p>&lt;script&gt; :) :like: ❤️</p>');
 assert.ok(output.includes('&lt;script&gt;'));assert.ok(output.includes('❤️'));assert.equal((output.match(/class="comment-emoji"/g)||[]).length,2);
});
test('smiley rendering preserves links, code, images, breaks and boundaries',()=>{
 const html='<p><a href="https://example.com/:)">:)</a><code>:)</code><br><img src="/x.svg" alt=":)"></p>';
 assert.equal(renderCommentEmojis(html),html);
 assert.equal(renderCommentEmojis('<p>https://example.com/:) word:)word</p>'),'<p>https://example.com/:) word:)word</p>');
});
