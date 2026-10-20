import test from 'node:test';
import assert from 'node:assert/strict';
import {parseMediaUrl,mediaEmbedHtml,mediaGalleryHtml} from '../src/lib/editor-media.mjs';
import {cleanHtml} from '../src/lib/core.mjs';
test('Supported share URLs normalize to exact providers and stable saveable embeds',()=>{
 for(const url of ['https://youtu.be/dQw4w9WgXcQ?si=tracking','https://www.youtube.com/watch?v=dQw4w9WgXcQ','https://youtube.com/shorts/dQw4w9WgXcQ','https://youtube.com/live/dQw4w9WgXcQ'])assert.equal(parseMediaUrl(url).href,'https://www.youtube.com/watch?v=dQw4w9WgXcQ');
 assert.equal(parseMediaUrl('https://vimeo.com/76979871').src,'https://player.vimeo.com/video/76979871');
 assert.equal(parseMediaUrl('https://player.vimeo.com/video/76979871').src,'https://player.vimeo.com/video/76979871');
 assert.equal(parseMediaUrl('https://vimeo.com/76979871/abcdef1234').src,'https://player.vimeo.com/video/76979871?h=abcdef1234');
 assert.equal(parseMediaUrl('https://twitter.com/example/status/1234567890?s=20').href,'https://x.com/i/web/status/1234567890');
 for(const url of ['https://x.com/i/web/status/1234567890','https://youtu.be/dQw4w9WgXcQ','https://vimeo.com/76979871']){const html=mediaEmbedHtml(url);assert.equal(cleanHtml(cleanHtml(html)),cleanHtml(html));assert.match(cleanHtml(html),/data-media-url=/);}
});
test('Provider lookalikes, credential URLs, script payloads and unsupported paths stay ordinary text',()=>{
 for(const url of ['javascript:alert(1)','https://youtube.com.evil.test/watch?v=dQw4w9WgXcQ','https://youtube.com@evil.test/watch?v=dQw4w9WgXcQ','https://user:pass@youtube.com/watch?v=dQw4w9WgXcQ','http://youtu.be/dQw4w9WgXcQ','https://x.com/user','https://vimeo.com/event/123','https://youtu.be/%22onload=alert(1)','https://youtube.com:444/watch?v=dQw4w9WgXcQ'])assert.equal(parseMediaUrl(url),null,url);
 const html=cleanHtml('<figure class="arena-embed" data-media-url="https://evil.test/"><script>alert(1)</script><iframe src="https://evil.test"></iframe><a href="javascript:alert(1)">Link</a></figure>');assert.doesNotMatch(html,/data-media-url|script|iframe|javascript/);
});
test('Gallery order, captions and alt survive sanitization without executable HTML',()=>{
 const html=mediaGalleryHtml([{url:'https://example.com/2.jpg',alt:'A "quote" <img onerror=x>',caption:'Two & <script>x</script>'},{url:'https://example.com/1.jpg',alt:'One'}]);
 const saved=cleanHtml(html);assert.match(saved,/class="arena-gallery"/);assert(saved.indexOf('2.jpg')<saved.indexOf('1.jpg'));assert.match(saved,/&lt;script&gt;/);assert.equal((saved.match(/<img /g)||[]).length,2);assert.equal(cleanHtml(saved),saved);
 assert.equal(mediaGalleryHtml([{url:'javascript:alert(1)',alt:'bad'}]),'');
});
