export const ALBUM_ID=/^[a-f0-9]{32}$/;
export function albumId(classes=''){const tokens=String(classes).split(/\s+/).filter(c=>c.startsWith('arena-album-ref-'));return tokens.length===1&&ALBUM_ID.test(tokens[0].slice(16))?tokens[0].slice(16):null;}
