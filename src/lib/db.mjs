import {createHash} from 'node:crypto';
import {cardSummary} from './card-summary.mjs';
import {instrumentDatabase,requestMemo} from './request-performance.mjs';
import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import {migrate,verifyMigrations} from './schema-migrations.mjs';
export const DATA_DIR = resolve(process.env.DATA_DIR || './data');
const reader=process.env.ARENA_GAME_READER==='1';
if(!reader)mkdirSync(DATA_DIR,{recursive:true});
export const db=instrumentDatabase(new DatabaseSync(resolve(DATA_DIR,'arena.sqlite'),{readOnly:reader}));
db.exec(reader?'PRAGMA query_only=ON; PRAGMA busy_timeout=0;':'PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=0;');
try{if(process.env.ARENA_SCHEMA_PREPARED==='1')verifyMigrations(db);else await migrate(db);}catch(error){db.close();throw error;}
/**
 * The caller owns the SQL projection; assertions are confined to this driver boundary.
 * @template {object} [T=Record<string, import('node:sqlite').SQLOutputValue>]
 * @param {string} sql
 * @param {...import('node:sqlite').SQLInputValue} args
 * @returns {T | undefined}
 */
export function one(sql,...args){return /** @type {T | undefined} */ (db.prepare(cardQuery(sql)).get(...args));}
/**
 * @template {object} [T=Record<string, import('node:sqlite').SQLOutputValue>]
 * @param {string} sql
 * @param {...import('node:sqlite').SQLInputValue} args
 * @returns {T[]}
 */
export function all(sql,...args){return /** @type {T[]} */ (db.prepare(cardQuery(sql)).all(...args));}
export const run=(sql,...args)=>db.prepare(sql).run(...args);
/** @returns {string} */
export function setting(key,fallback='') { return requestMemo('setting:'+key,()=>one('SELECT value FROM settings WHERE key=?',key))?.value || fallback; }
/** @returns {{posts:number,drafts:number,comments:number,members:number,categories:number,media:number}} */
export function stats() { return {posts:one("SELECT COUNT(*) n FROM posts WHERE status='published'").n,drafts:one("SELECT COUNT(*) n FROM posts WHERE status='draft'").n,comments:one('SELECT COUNT(*) n FROM comments').n,members:one('SELECT COUNT(*) n FROM members').n,categories:one('SELECT COUNT(*) n FROM categories').n,media:one('SELECT COUNT(*) n FROM media').n}; }
export {number} from './format.mjs';
export const date=(value,long=false)=>new Intl.DateTimeFormat('tr-TR',{day:'numeric',month:long?'long':'short',year:'numeric',timeZone:'Europe/Istanbul'}).format(new Date(Number(value)*1000));
export const postSelect=`SELECT p.*,c.name category,c.slug category_slug,m.display_name author,m.login author_login,(SELECT COUNT(*) FROM comment_entries x WHERE x.post_id=p.id AND x.status='approved') comment_count FROM posts p JOIN categories c ON c.id=p.category_id JOIN members m ON m.id=p.author_id`;

// Derived at read time; no persistent schema or write-path changes. Full bodies
// are not retained in card result sets. Request memo avoids repeated sanitization.
db.function('arena_card_summary',(id,content,excerpt)=>{
 const key=createHash('sha256').update(String(content.length)+':').update(content).update(excerpt).digest('hex');
 return requestMemo('card-summary:'+id+':'+key,()=>JSON.stringify(cardSummary(content,excerpt)));
});
const cardMarker='/* arena-card */ ';
export const cardSelect=cardMarker+postSelect.replace('p.*,',"p.id,p.title,p.slug,'' content,p.excerpt,p.category_id,p.author_id,p.status,p.created_at,p.updated_at,p.cover,");
function cardQuery(sql){
 if(!sql.startsWith(cardMarker))return sql;
 // Sort/page lightweight rows first; derive text only for selected IDs, within
 // the SAME SQLite read snapshot. The ordinal preserves the original ordering.
 const fields='id,title,slug,content,excerpt,category_id,author_id,status,created_at,updated_at,cover,category,category_slug,author,author_login,comment_count'.split(',').map(k=>'o.'+k).join(',');
 return `SELECT * FROM (WITH picked AS MATERIALIZED (${sql.slice(cardMarker.length)}), ordered AS MATERIALIZED (SELECT picked.*,ROW_NUMBER() OVER () ordinal FROM picked) SELECT ${fields},arena_card_summary(p.id,p.content,p.excerpt) card_summary${sql.includes(' recent_comments')?',o.recent_comments':''} FROM ordered o JOIN posts p ON p.id=o.id ORDER BY o.ordinal)`;
}
