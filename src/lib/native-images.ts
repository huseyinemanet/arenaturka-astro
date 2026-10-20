import {cloudinaryVariantUrl} from './images.mjs';
import {originalMedia} from './media-cache.mjs';
import {one} from './db.mjs';

// The attribute counterpart to optimizeImages(), preserving its shared-viewport
// URLs, srcsets, sizes and first-content-image priority without parsing markup.
export function nativeImageAttributes(attributes:Record<string,string>,priority=false){
 const src=attributes.src;
 if(!src||Object.hasOwn(attributes,'data-optimized-image'))return attributes;
 const match=src.match(/^\/media\/([a-f0-9]{24}\.(?:png|jpg|gif|webp|avif))$/);
 if(match&&!originalMedia.has(match[1]))originalMedia.set(match[1],one('SELECT COALESCE(cloudinary_url,original_url) original_url FROM media WHERE filename=?',match[1])?.original_url||null);
 const original=(match?originalMedia.get(match[1]):null)||src,cloud=cloudinaryVariantUrl(original,640),fallback=src==='/tema/assets/6bdcba94dbe4f7df.png';
 if(!cloud&&!fallback)return attributes;
 const role=attributes['data-image-role']||'content',widths=role==='sidebar'?[96,160]:[320,480,640,960,1280];
 const url=w=>fallback?'/tema/images/fallback-'+w+'.webp':cloudinaryVariantUrl(original,w);
 const sizes=role==='sidebar'?'64px':role==='card'?'(max-width: 809.98px) calc(100vw - 40px), 300px':role==='feature-small'?'(max-width: 809.98px) calc(100vw - 40px), (max-width:1399.98px) calc((100vw - 224px)/3), 400px':role==='feature'?'(max-width: 809.98px) calc(100vw - 40px), (max-width:1399.98px) calc((100vw - 192px)/2), 620px':'(max-width:809.98px) calc(100vw - 40px), (max-width:1399.98px) calc((100vw - 160px)*.68), 840px';
 const high=priority&&['feature','hero','card'].includes(role);
 return {...attributes,src:url(role==='sidebar'?160:640),srcset:widths.map(w=>url(w)+' '+w+'w').join(', '),sizes,decoding:'async',loading:high?'eager':'lazy',fetchpriority:high?'high':'low','data-optimized-image':'1'};
}
