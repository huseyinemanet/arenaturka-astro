import {rssBody,discoveryResponse} from '../lib/discovery.mjs';
export const GET=({request})=>discoveryResponse(rssBody(),'application/rss+xml',request);
