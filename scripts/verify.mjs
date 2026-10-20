import {readFileSync,writeFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {db,all,stats,one,DATA_DIR} from '../src/lib/db.mjs';
import {digest,plain,cleanHtml} from '../src/lib/core.mjs';
const errors=[];
for(const r of all('SELECT filename,sha256 FROM media'))if(digest(readFileSync(resolve(DATA_DIR,'media',r.filename)))!==r.sha256)errors.push('Media '+r.filename);
for(const t of ['posts','comments','members','categories','media']){const n=one('SELECT COUNT(*) n FROM '+t).n;const expected={posts:3058,comments:3171,members:108,categories:27,media:3056}[t];if(n!==expected)errors.push(t+' count '+n);}
if(all('PRAGMA foreign_key_check').length)errors.push('Foreign keys');
if(one('PRAGMA integrity_check').integrity_check!=='ok')errors.push('SQLite integrity');
if(process.argv[2]){
 const source=JSON.parse(readFileSync(resolve(process.argv[2],'source.json'),'utf8'));
 const messages=new Map(source.messages.map(m=>[Number(m.ID_MSG),m]));
 const first=new Set(source.topics.map(t=>Number(t.ID_FIRST_MSG)));
 const normalize=value=>plain(value).replace(/\s+/g,' ').trim();
 for(const t of source.topics){const p=one('SELECT * FROM posts WHERE id=?',Number(t.ID_TOPIC)),m=messages.get(Number(t.ID_FIRST_MSG));if(!p||p.source_message_id!==Number(m.ID_MSG)||p.author_id!==Number(m.ID_MEMBER)||p.category_id!==Number(t.ID_BOARD)||p.created_at!==Number(m.posterTime)||p.source_hash!==m.source_sha256||normalize(p.title)!==normalize(m.subject)||normalize(p.content)!==normalize(cleanHtml(m.html)))errors.push('Topic '+t.ID_TOPIC);}
 for(const m of source.messages)if(!first.has(Number(m.ID_MSG))){const c=one('SELECT * FROM comments WHERE id=?',Number(m.ID_MSG));if(!c||c.post_id!==Number(m.ID_TOPIC)||c.author_id!==Number(m.ID_MEMBER)||c.created_at!==Number(m.posterTime)||c.source_hash!==m.source_sha256||normalize(c.content)!==normalize(cleanHtml(m.html)))errors.push('Comment '+m.ID_MSG);}
 for(const m of source.members){const u=one('SELECT * FROM members WHERE id=?',Number(m.ID_MEMBER));if(!u||u.email!==m.emailAddress||u.registered_at!==Number(m.dateRegistered)||normalize(u.display_name)!==normalize(m.realName||m.memberName))errors.push('Member '+m.ID_MEMBER);}
}
const report={checked_at:new Date().toISOString(),actual:stats(),media_sha256_checked:all('SELECT id FROM media').length,errors,pass:!errors.length};
writeFileSync(resolve(DATA_DIR,'verification.json'),JSON.stringify(report,null,2));console.log(JSON.stringify(report));db.close();if(errors.length)process.exitCode=1;
