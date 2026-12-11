import {test} from 'node:test';
import assert from 'node:assert/strict';
import {articleCoverVideo} from '../src/lib/article-cover-video';
import {cleanHtml} from '../src/lib/content-html.mjs';
import {mediaEmbedHtml} from '../src/lib/editor-media.mjs';
test('only explicitly selected YouTube embeds replace the cover without duplicating the body',()=>{
 const embed=mediaEmbedHtml('https://youtu.be/388LHOaGGrc'),marked=embed.replace('arena-embed','arena-embed article-cover-video');
 const input='<p>Before</p>'+marked+'<p>After</p>',result=articleCoverVideo(cleanHtml(input));
 assert.equal(result.video?.id,'388LHOaGGrc');assert.equal(result.body,'<p>Before</p><p>After</p>');assert.equal(articleCoverVideo(embed).video,null);
 for(const url of ['https://evil.test/watch?v=388LHOaGGrc','https://vimeo.com/1234']){const bad=marked.replace('https://www.youtube.com/watch?v=388LHOaGGrc',url);assert.equal(articleCoverVideo(cleanHtml(bad)).video,null);}
});
test('video title is plain text and duplicate selections retain subsequent content',()=>{
 const embed='<figure class="arena-embed article-cover-video" data-media-url="https://youtu.be/388LHOaGGrc"><a>Model Y &amp; L</a></figure>';
 const result=articleCoverVideo(embed+embed);assert.equal(result.video?.title,'Model Y & L');assert.equal(result.body,embed);
});
