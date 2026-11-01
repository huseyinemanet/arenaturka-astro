import {createHash} from 'node:crypto';
import {db} from './db.mjs';
import defaults from './comment-emojis.json' with {type:'json'};
import sanitizeHtml from 'sanitize-html';
export const emojiDefaults=defaults.map((e,i)=>({...e,id:i+1,src:'/tema/smileys/'+e.file+'.svg',tooltip:e.label,aliases:[],enabled:true,size:22}));
export function emojiState(){const raw=db.prepare('SELECT value FROM settings WHERE key=?').get('comment_emoji_catalog')?.value;return raw?JSON.parse(raw):{revision:0,items:emojiDefaults};}
export const publicEmojis=()=>emojiState().items.map(({image,...e})=>e);
export function saveEmojiState(state){db.prepare('INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').run('comment_emoji_catalog',JSON.stringify({...state,revision:state.revision+1}));}
export function validateEmoji(form,items){
 const label=String(form.get('label')||'').trim(),tooltip=String(form.get('tooltip')||'').trim(),code=String(form.get('code')||'').trim(),aliases=String(form.get('aliases')||'').split(/\r?\n/).map(s=>s.trim()).filter(Boolean),size=Number(form.get('size')),id=Number(form.get('id'));
 if(!label||label.length>80||tooltip.length>200||!Number.isInteger(size)||size<12||size>64)throw new Error('Ad (1–80 karakter), tooltip (en fazla 200 karakter) ve boyut (12–64) geçerli olmalı.');
 const codes=[code,...aliases];if(codes.length>11||codes.some(c=>!c||c.length>40||/[\s\x00-\x1f\x7f]/.test(c))||new Set(codes).size!==codes.length)throw new Error('Kısayollar boşluksuz ve benzersiz olmalı (en fazla 40 karakter, 10 alternatif).');
 if(items.some(e=>e.id!==id&&[e.code,...e.aliases].some(c=>codes.includes(c))))throw new Error('Bu kısayol başka bir emojide kullanılıyor.');
 return {label,tooltip,code,aliases,size,enabled:form.get('enabled')==='1'};
}
export async function emojiUpload(file){
 if(!file?.size)return null;if(file.size>256*1024)throw new Error('Görsel en fazla 256 KB olabilir.');
 let bytes=Buffer.from(await file.arrayBuffer()),ext=String(file.name).split('.').pop().toLowerCase();
 if(ext==='svg'){
  const source=bytes.toString('utf8');if(!/<svg[\s>]/i.test(source))throw new Error('Geçersiz SVG.');
  const clean=sanitizeHtml(source,{allowedTags:['svg','g','path','circle','ellipse','rect','line','polyline','polygon','defs','linearGradient','radialGradient','stop','clipPath','title','desc'],allowedAttributes:{'*':['viewBox','xmlns','width','height','x','y','x1','x2','y1','y2','cx','cy','r','rx','ry','d','points','fill','fill-rule','stroke','stroke-width','stroke-linecap','stroke-linejoin','opacity','fill-opacity','stroke-opacity','transform','offset','stop-color','stop-opacity','id']},parser:{lowerCaseTags:false,lowerCaseAttributeNames:false}});
  if(/(?:https?:|data:|javascript:|url\s*\()/i.test(clean.replace(/xmlns="http:\/\/www\.w3\.org\/2000\/svg"/g,'')))throw new Error('SVG dış kaynak veya URL içeremez.');bytes=Buffer.from(clean);
 }else if(!(ext==='png'&&bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])))&&!(ext==='gif'&&/^GIF8[79]a$/.test(bytes.subarray(0,6).toString()))&&!(ext==='webp'&&bytes.subarray(0,4).toString()==='RIFF'&&bytes.subarray(8,12).toString()==='WEBP'))throw new Error('SVG, PNG, GIF veya WEBP seçin.');
 const hash=createHash('sha256').update(bytes).digest('hex');return {image:bytes.toString('base64'),src:'/emoji-images/'+hash+'.'+ext,ext};
}
