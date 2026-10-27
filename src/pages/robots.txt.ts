import {SEO} from '../lib/site-config.mjs';
import {robotsBody} from '../lib/robots.mjs';
export const GET=()=>new Response(robotsBody(SEO),{headers:{'Content-Type':'text/plain; charset=utf-8'}});
