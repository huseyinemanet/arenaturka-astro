import {readFileSync,writeFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {db,one,all,DATA_DIR} from '../src/lib/db.mjs';
const source=JSON.parse(readFileSync(process.argv[2],'utf8'));
const put=db.prepare('INSERT INTO tags(id,name,normalized,letter,source_usage_count,created_at) VALUES(?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET name=excluded.name,normalized=excluded.normalized,letter=excluded.letter,source_usage_count=excluded.source_usage_count,created_at=excluded.created_at');
const link=db.prepare('INSERT OR IGNORE INTO post_tags(post_id,tag_id) VALUES(?,?)');
const relation=db.prepare('INSERT INTO source_hashtag_relations(id,tag_id,message_id,post_id) VALUES(?,?,?,?) ON CONFLICT(id) DO UPDATE SET tag_id=excluded.tag_id,message_id=excluded.message_id,post_id=excluded.post_id');
const errors=[];
for(const r of source.relations)if(!one('SELECT id FROM posts WHERE id=?',r.topic_id))errors.push('Missing topic '+r.topic_id);
if(errors.length)throw new Error(errors.join('\n'));
db.exec('BEGIN IMMEDIATE');
try{
 for(const t of source.tags)put.run(t.id,t.name,t.normalized,t.letter,t.usage_count,t.created_at);
 for(const r of source.relations){link.run(r.topic_id,r.tag_id);relation.run(r.id,r.tag_id,r.message_id,r.topic_id);}
 db.exec('COMMIT');
}catch(e){db.exec('ROLLBACK');throw e;}
for(const t of source.tags){const actual=one('SELECT * FROM tags WHERE id=?',t.id);if(!actual||actual.name!==t.name||actual.normalized!==t.normalized||actual.source_usage_count!==t.usage_count||actual.created_at!==t.created_at)errors.push('Tag '+t.id);}
for(const r of source.relations){const actual=one('SELECT * FROM source_hashtag_relations WHERE id=?',r.id);if(!one('SELECT 1 FROM post_tags WHERE post_id=? AND tag_id=?',r.topic_id,r.tag_id)||!actual||actual.tag_id!==r.tag_id||actual.message_id!==r.message_id||actual.post_id!==r.topic_id)errors.push('Relation '+r.id);}
const expected={tags:source.tags.length,message_relations:source.relations.length,post_relations:new Set(source.relations.map(r=>r.topic_id+':'+r.tag_id)).size,tagged_posts:new Set(source.relations.map(r=>r.topic_id)).size};
const actual={tags:one('SELECT COUNT(*) n FROM tags').n,message_relations:one('SELECT COUNT(*) n FROM source_hashtag_relations').n,post_relations:one('SELECT COUNT(*) n FROM post_tags').n,tagged_posts:one('SELECT COUNT(DISTINCT post_id) n FROM post_tags').n};
for(const k in expected)if(actual[k]!==expected[k])errors.push('Count '+k);
if(all('PRAGMA foreign_key_check').length)errors.push('Foreign keys');
const report={checked_at:new Date().toISOString(),expected,actual,errors,pass:!errors.length};
writeFileSync(resolve(DATA_DIR,'hashtag-verification.json'),JSON.stringify(report,null,2));
console.log(JSON.stringify(report));db.close();if(errors.length)process.exitCode=1;
