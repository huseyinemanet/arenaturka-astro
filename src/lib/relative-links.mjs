import {SEO} from './site-config.mjs';
const escape=value=>value.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
const pattern=new RegExp('(<a\\b[^>]*?\\shref=)(["\'])'+escape(SEO.origin)+'(?=([/?#"\']))','gi');
/** Makes same-site anchors origin-relative. Canonical, Open Graph and structured data stay absolute. */
export const relativeLinks=html=>html.replace(pattern,(match,start,quote,next)=>start+quote+(next===quote?'/':''));
export async function relativeLinkResponse(response){
 if(!response.body||!response.headers.get('content-type')?.includes('text/html'))return response;
 const html=await response.text(),next=relativeLinks(html),headers=new Headers(response.headers);
 if(next!==html){headers.delete('content-length');headers.delete('etag');}
 return new Response(next,{status:response.status,statusText:response.statusText,headers});
}
