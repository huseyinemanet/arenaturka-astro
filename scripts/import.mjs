import { readFileSync, writeFileSync, mkdirSync, copyFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { db,run,one,all,stats,DATA_DIR } from '../src/lib/db.mjs';
import {RESERVED_SLUGS} from '../src/lib/urls.mjs';
import {cleanHtml,plain,searchable,hashPassword,token,SITE,digest,slugify,restoreYouTubeEmbeds} from '../src/lib/core.mjs';
const root=resolve(process.argv[2]||'../private/migration');
const source=JSON.parse(readFileSync(resolve(root,'source.json'),'utf8'));
const manifest=JSON.parse(readFileSync(resolve(root,'media-manifest.json'),'utf8'));
mkdirSync(resolve(DATA_DIR,'media'),{recursive:true});
const media=new Map(manifest.filter(r=>r.status==='ok').map(r=>[r.url,r]));
const messages=new Map(source.messages.map(m=>[Number(m.ID_MSG),m]));
const postSlugs=new Map(),usedSlugs=new Set(RESERVED_SLUGS);
for(const t of source.topics){const base=slugify(decode(messages.get(Number(t.ID_FIRST_MSG)).subject));let slug=base,i=2;while(usedSlugs.has(slug))slug=base+'-'+i++;usedSlugs.add(slug);postSlugs.set(Number(t.ID_TOPIC),slug);}
const sourceUrls=new Map(Object.entries(source.url_map).map(([id,url])=>[url,SITE+'/yazi/'+postSlugs.get(Number(id))]));
function rewrite(content) {
  let value=content;
  for(const [url,r] of media) if(value.includes(url)) value=value.split(url).join('/media/'+r.file);
  value=value.replace(/href=(['"])(.*?)\1/gi,(full,quote,url)=>{
    const u=url.replace(/&amp;/g,'&'),base=u.split('#')[0];
    let target=sourceUrls.get(base);
    const t=u.match(/^https?:\/\/(?:www\.)?arenaturka\.com\/index\.php\?topic=(\d+)/);
    if(!target&&t&&postSlugs.has(Number(t[1]))) target=SITE+'/yazi/'+postSlugs.get(Number(t[1]));
    if(!target) return full;
    const msg=u.match(/#msg(\d+)/);if(msg) target+='#yorum-'+msg[1];
    return 'href='+quote+target+quote;
  });
  return cleanHtml(restoreYouTubeEmbeds(value));
}
function decode(value){return String(value).replace(/&#x([\da-f]+);/gi,(_,h)=>String.fromCodePoint(parseInt(h,16))).replace(/&#(\d+);/g,(_,n)=>String.fromCodePoint(Number(n))).replace(/&amp;/g,'&').replace(/&quot;/g,'"').replace(/&#039;|&apos;/g,"'").replace(/&lt;/g,'<').replace(/&gt;/g,'>');}
db.exec('BEGIN IMMEDIATE');
try{
 for(const m of source.members) run('INSERT OR IGNORE INTO members(id,login,display_name,email,registered_at) VALUES(?,?,?,?,?)',Number(m.ID_MEMBER),m.memberName,decode(m.realName||m.memberName),m.emailAddress,Number(m.dateRegistered));
 for(const c of source.boards) run('INSERT OR IGNORE INTO categories(id,name,description,slug) VALUES(?,?,?,?)',Number(c.ID_BOARD),decode(c.name),plain(decode(c.description)),'smf-board-'+c.ID_BOARD);
 for(const t of source.topics){
  const m=messages.get(Number(t.ID_FIRST_MSG)),content=rewrite(m.html);
  const images=[...m.html.matchAll(/<img[^>]+src=['"]([^'"]+)/gi)].map(x=>x[1].replace(/&amp;/g,'&'));
  const cover=images.find(u=>media.has(u)&&!u.includes('/Smileys/'));
  run('INSERT OR IGNORE INTO posts(id,title,slug,content,excerpt,category_id,author_id,created_at,updated_at,cover,source_message_id,source_hash,search_text) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)',Number(t.ID_TOPIC),decode(m.subject),postSlugs.get(Number(t.ID_TOPIC)),content,plain(content).slice(0,230),Number(t.ID_BOARD),Number(m.ID_MEMBER),Number(m.posterTime),Number(m.modifiedTime||m.posterTime),cover?'/media/'+media.get(cover).file:null,Number(m.ID_MSG),m.source_sha256,searchable(decode(m.subject)+' '+plain(content)));
 }
 const firstIds=new Set(source.topics.map(t=>Number(t.ID_FIRST_MSG)));
 for(const m of source.messages) if(!firstIds.has(Number(m.ID_MSG))) run('INSERT OR IGNORE INTO comments(id,post_id,author_id,author_name,content,created_at,source_hash) VALUES(?,?,?,?,?,?,?)',Number(m.ID_MSG),Number(m.ID_TOPIC),Number(m.ID_MEMBER),decode(m.posterName),rewrite(m.html),Number(m.posterTime),m.source_sha256);
 for(const [url,r] of media){
  const target=resolve(DATA_DIR,'media',r.file);
  if(!existsSync(target))copyFileSync(resolve(root,'media',r.file),target);
  run('INSERT OR IGNORE INTO media(filename,original_url,sha256,mime,size,created_at,alt) VALUES(?,?,?,?,?,?,?)',r.file,url,r.sha256,r.mime,r.size,Math.floor(Date.now()/1000),'ArenaTurka arşiv görseli');
 }
 run('INSERT OR IGNORE INTO settings VALUES(?,?)','site_title','ArenaTurka');
 run('INSERT OR IGNORE INTO settings VALUES(?,?)','snapshot_at',source.exported_at);
 run('INSERT OR IGNORE INTO settings VALUES(?,?)','source_counts',JSON.stringify(source.counts));
 if(!one('SELECT id FROM admins LIMIT 1')){
  const username='arenaturka_admin',password=token();
  run('INSERT INTO admins(username,password_hash) VALUES(?,?)',username,await hashPassword(password));
  writeFileSync(resolve(DATA_DIR,'admin-access.json'),JSON.stringify({url:SITE+'/admin',username,password},null,2),{mode:0o600});
 }
 db.exec('COMMIT');
}catch(error){db.exec('ROLLBACK');throw error;}
const report={source:source.counts,actual:stats(),errors:[],imported_at:new Date().toISOString()};
if(report.actual.posts!==source.topics.length||report.actual.comments!==source.messages.length-source.topics.length||report.actual.members!==source.members.length||report.actual.categories!==source.boards.length||report.actual.media!==media.size)report.errors.push('Count mismatch');
for(const t of source.topics){const m=messages.get(Number(t.ID_FIRST_MSG)),p=one('SELECT * FROM posts WHERE id=?',Number(t.ID_TOPIC));if(!p||p.source_message_id!==Number(m.ID_MSG)||p.author_id!==Number(m.ID_MEMBER)||p.created_at!==Number(m.posterTime)||p.source_hash!==m.source_sha256||p.title!==decode(m.subject)||p.content!==rewrite(m.html))report.errors.push('Topic '+t.ID_TOPIC);}
for(const m of source.messages){const c=one('SELECT * FROM comments WHERE id=?',Number(m.ID_MSG));if(c&&(c.post_id!==Number(m.ID_TOPIC)||c.author_id!==Number(m.ID_MEMBER)||c.created_at!==Number(m.posterTime)||c.source_hash!==m.source_sha256||c.content!==rewrite(m.html)))report.errors.push('Comment '+m.ID_MSG);}
for(const r of media.values())if(digest(readFileSync(resolve(DATA_DIR,'media',r.file)))!==r.sha256)report.errors.push('Media '+r.file);
writeFileSync(resolve(DATA_DIR,'import-report.json'),JSON.stringify(report,null,2));
run('INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value','import_report',JSON.stringify(report));
console.log(JSON.stringify(report));
if(report.errors.length)process.exitCode=1;
