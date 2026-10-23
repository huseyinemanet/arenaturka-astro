import {SEO} from '../lib/site-config.mjs';
export const GET=()=>new Response(SEO.indexable?'User-agent: *\nDisallow: /is-birligi\nDisallow: /admin\nDisallow: /api/\nDisallow: /tema-servis/\nSitemap: '+SEO.origin+'/sitemap.xml\n':'User-agent: *\nDisallow: /\n',{headers:{'Content-Type':'text/plain; charset=utf-8'}});
