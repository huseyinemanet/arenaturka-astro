import {decodeHTML} from 'entities';
// The legacy layout detected this exact class after fragment serialization.
// Match the equivalent source values before rendering, including single quotes,
// unquoted values and encoded characters, without inspecting a rendered page.
export function videoInContent(...fragments:string[]){
 return fragments.some(html=>Array.from(html.matchAll(/\bclass\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/gi)).some(match=>decodeHTML(match[1]??match[2]??match[3])==='arena-video'));
}
