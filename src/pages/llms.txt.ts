import {llmsBody,discoveryResponse} from '../lib/discovery.mjs';
export const GET=({request})=>discoveryResponse(llmsBody(),'text/plain',request);
