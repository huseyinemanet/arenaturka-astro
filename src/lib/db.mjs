import {instrumentDatabase,requestMemo} from './request-performance.mjs';
import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import {migrate,verifyMigrations} from './schema-migrations.mjs';
export const DATA_DIR = resolve(process.env.DATA_DIR || './data');
mkdirSync(DATA_DIR,{recursive:true});
export const db=instrumentDatabase(new DatabaseSync(resolve(DATA_DIR,'arena.sqlite')));
db.exec('PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=0;');
try{if(process.env.ARENA_SCHEMA_PREPARED==='1')verifyMigrations(db);else await migrate(db);}catch(error){db.close();throw error;}
/**
 * The caller owns the SQL projection; assertions are confined to this driver boundary.
 * @template {object} [T=Record<string, import('node:sqlite').SQLOutputValue>]
 * @param {string} sql
 * @param {...import('node:sqlite').SQLInputValue} args
 * @returns {T | undefined}
 */
export function one(sql,...args){return /** @type {T | undefined} */ (db.prepare(sql).get(...args));}
/**
 * @template {object} [T=Record<string, import('node:sqlite').SQLOutputValue>]
 * @param {string} sql
 * @param {...import('node:sqlite').SQLInputValue} args
 * @returns {T[]}
 */
export function all(sql,...args){return /** @type {T[]} */ (db.prepare(sql).all(...args));}
export const run=(sql,...args)=>db.prepare(sql).run(...args);
/** @returns {string} */
export function setting(key,fallback='') { return requestMemo('setting:'+key,()=>one('SELECT value FROM settings WHERE key=?',key))?.value || fallback; }
/** @returns {{posts:number,drafts:number,comments:number,members:number,categories:number,media:number}} */
export function stats() { return {posts:one("SELECT COUNT(*) n FROM posts WHERE status='published'").n,drafts:one("SELECT COUNT(*) n FROM posts WHERE status='draft'").n,comments:one('SELECT COUNT(*) n FROM comments').n,members:one('SELECT COUNT(*) n FROM members').n,categories:one('SELECT COUNT(*) n FROM categories').n,media:one('SELECT COUNT(*) n FROM media').n}; }
export {number} from './format.mjs';
export const date=(value,long=false)=>new Intl.DateTimeFormat('tr-TR',{day:'numeric',month:long?'long':'short',year:'numeric',timeZone:'Europe/Istanbul'}).format(new Date(Number(value)*1000));
export const postSelect=`SELECT p.*,c.name category,c.slug category_slug,m.display_name author,m.login author_login,(SELECT COUNT(*) FROM comment_entries x WHERE x.post_id=p.id AND x.status='approved') comment_count FROM posts p JOIN categories c ON c.id=p.category_id JOIN members m ON m.id=p.author_id`;
