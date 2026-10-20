import test from 'node:test';import assert from 'node:assert/strict';
import {cloudinaryVariantUrl,optimizeImages,EMPTY_IMAGE} from '../src/lib/images.mjs';
const source='https://res.cloudinary.com/dr0lghkx2/image/upload/v123/arenaturka/cover.png';
test('Cloudinary variants preserve version and asset and limit size with WebP quality',()=>{assert.equal(cloudinaryVariantUrl(source,640),'https://res.cloudinary.com/dr0lghkx2/image/upload/c_limit,w_640,f_webp,q_auto:good/v123/arenaturka/cover.png');assert.equal(cloudinaryVariantUrl(source.replace('/v123/','/c_crop,w_1200/v123/'),320),'https://res.cloudinary.com/dr0lghkx2/image/upload/c_crop,w_1200/c_limit,w_320,f_webp,q_auto:good/v123/arenaturka/cover.png');for(const bad of ['https://evil.test/'+source,'http://res.cloudinary.com/dr0lghkx2/image/upload/v123/a.png','https://res.cloudinary.com/other/image/upload/a.png'])assert.equal(cloudinaryVariantUrl(bad,640),null);assert.equal(cloudinaryVariantUrl(source,9000),null);});
test('Responsive images keep SEO src, prioritize one LCP image and gate hidden layouts',()=>{const original='<img src="/media/a.png" data-image-role="feature" width="1200" height="675"><img src="/media/a.png" data-image-role="feature">';const html=optimizeImages(original,{variant:'mobile',lookup:()=>source,priority:true});assert.ok(html.includes('media="(min-width: 810px)"'));assert.ok(html.includes(EMPTY_IMAGE));assert.equal((html.match(/fetchpriority="high"/g)||[]).length,1);assert.equal((html.match(/loading="eager"/g)||[]).length,1);assert.ok(html.includes('1280w'));assert.ok(!html.includes('src="/media/a.png"'));assert.ok(html.includes('width="1200" height="675"'));assert.equal(optimizeImages(html),html);});
test('Non-image links, avatars and external unknown media remain intact',()=>{const html='<a href="'+source+'">Original</a><img src="/tema/avatars/1.jpg"><img src="https://example.com/a.png">';assert.equal(optimizeImages(html),html);});

test('Deferred header slides receive the same bounded responsive sources as the first slide',async()=>{
 const {headerSlideAttributes}=await import('../src/lib/images.mjs');
 const url='https://res.cloudinary.com/dr0lghkx2/image/upload/arenaturka/astro/header-games-20261019/gta-vi.webp';
 const first=headerSlideAttributes(url),deferred=headerSlideAttributes(url,true);
 assert.match(first,/^src="https:.*w_960,f_webp,q_auto:good/);
 assert.match(deferred,/^data-src="https:.*w_960,f_webp,q_auto:good/);
 assert.match(deferred,/data-srcset=".*480w.*640w.*960w" data-sizes=/);
 assert.equal(optimizeImages('<img '+first+'>'),'<img '+first+'>');
 assert.equal(optimizeImages('<img '+deferred+'>'),'<img '+deferred+'>');
});

test('Local header derivatives never select original CDN files',async()=>{
 const {headerSlideAttributes}=await import('../src/lib/images.mjs');
 const attrs=headerSlideAttributes('/tema/header-images/gta-vi',true);
 assert.match(attrs,/data-src="\/tema\/header-images\/gta-vi-960.webp"/);
 assert.match(attrs,/gta-vi-480.webp 480w/);assert(!attrs.includes('cloudinary'));
});
