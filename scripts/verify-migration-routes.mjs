import assert from 'node:assert/strict';
import {one,all,db} from '../src/lib/db.mjs';
import legacy from '../src/lib/legacy-topics.json' with {type:'json'};
import {legacyPath} from '../src/lib/public-routes.mjs';
const origin=process.env.PUBLIC_SITE_URL||'https://arenaturka.com';let topics=0,messages=0;
for(const [path,id] of Object.entries(legacy)){
 const post=one("SELECT slug FROM posts WHERE id=? AND status='published'",id);if(!post)continue;
 assert.equal(legacyPath(new URL(path,origin)),'/'+post.slug);
 assert.equal(legacyPath(new URL('/index.php?topic='+id+'.0',origin)),'/'+post.slug);topics++;
}
for(const c of all("SELECT c.id,c.post_id,p.slug FROM comments c JOIN posts p ON p.id=c.post_id WHERE c.status='approved' AND p.status='published'")){
 const target=legacyPath(new URL('/index.php?topic='+c.post_id+'.msg'+c.id,origin));assert(target.endsWith('#yorum-'+c.id));assert(target.startsWith('/'+c.slug));messages++;
}
assert.equal(one('PRAGMA integrity_check').integrity_check,'ok');assert.equal(all('PRAGMA foreign_key_check').length,0);
console.log(JSON.stringify({pass:true,legacy_topic_paths:topics,legacy_numeric_topic_links:topics,legacy_message_links:messages,google_bindings:one('SELECT count(*) n FROM google_accounts').n,members:one('SELECT count(*) n FROM members').n,sqlite_integrity:'ok',foreign_key_errors:0}));db.close();
