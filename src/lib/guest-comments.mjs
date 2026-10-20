import {createHmac} from 'node:crypto';
import {one,run} from './db.mjs';
import {token,safeEqual} from './core.mjs';
if(!one("SELECT value FROM settings WHERE key='comment_secret'"))run("INSERT OR IGNORE INTO settings(key,value) VALUES('comment_secret',?)",token());
const secret=one("SELECT value FROM settings WHERE key='comment_secret'").value;
export const signComment=value=>createHmac('sha256',secret).update(String(value)).digest('hex');
export const commentFormToken=(postId,now=Math.floor(Date.now()/1000))=>now+'.'+signComment(postId+':'+now);
export const validCommentToken=(value,postId,now=Math.floor(Date.now()/1000))=>{const [time,signature]=String(value).split('.');return /^\d+$/.test(time)&&Number(time)<=now&&now-Number(time)<=86400&&safeEqual(signature||'',signComment(postId+':'+time));};
