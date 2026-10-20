import {all,one,run} from './db.mjs';

export function saveGroup(input){
 const id=Number(input.id||0),name=String(input.name||'').trim(),description=String(input.description||'').trim(),kind=String(input.kind||''),color=String(input.color||'');
 const raw=String(input.min_comments??''),minimum=Number(raw);
 if(!Number.isSafeInteger(id)||id<0||!name||name.length>60||description.length>300||!['automatic','manual'].includes(kind)||!/^#[0-9a-f]{6}$/i.test(color)||kind==='automatic'&&(!/^\d+$/.test(raw)||!Number.isSafeInteger(minimum)||minimum>1000000000))return {error:'Ad, grup türü, renk ve yorum eşiğini kontrol edin.',status:400};
 const existing=id?one('SELECT * FROM member_groups WHERE id=?',id):null;
 if(id&&!existing)return {error:'Grup bulunamadı.',status:404};
 if(existing&&existing.kind!==kind)return {error:'Grubun türü değiştirilemez. Yeni bir grup oluşturun.',status:400};
 if(one('SELECT id FROM member_groups WHERE name=? COLLATE NOCASE AND id!=?',name,id))return {error:'Bu grup adı zaten kullanılıyor.',status:409};
 if(kind==='automatic'&&one('SELECT id FROM member_groups WHERE kind=\'automatic\' AND min_comments=? AND id!=?',minimum,id))return {error:'Bu yorum eşiği başka bir rütbede kullanılıyor.',status:409};
 if(id)run('UPDATE member_groups SET name=?,description=?,color=?,min_comments=? WHERE id=?',name,description,color,kind==='automatic'?minimum:null,id);
 else run('INSERT INTO member_groups(name,description,kind,color,min_comments) VALUES(?,?,?,?,?)',name,description,kind,color,kind==='automatic'?minimum:null);
 return {saved:true};
}
export function deleteGroup(id){
 if(!Number.isSafeInteger(id)||id<1)return {error:'Geçersiz grup.',status:400};
 if(!run('DELETE FROM member_groups WHERE id=?',id).changes)return {error:'Grup bulunamadı.',status:404};
 return {saved:true};
}
export function assignGroup(memberId,groupId){
 if(!Number.isSafeInteger(memberId)||!one('SELECT id FROM members WHERE id=?',memberId))return {error:'Üye bulunamadı.',status:404};
 if(!Number.isSafeInteger(groupId)||groupId<0||groupId&&!one("SELECT id FROM member_groups WHERE id=? AND kind='manual'",groupId))return {error:'Geçerli bir özel grup seçin.',status:400};
 run('UPDATE members SET assigned_group_id=? WHERE id=?',groupId||null,memberId);
 return {saved:true};
}
// Count published topics once alongside approved account-linked replies; avoid joining both sets.
export function memberLevels(ids){
 const unique=[...new Set(ids.filter(id=>Number.isSafeInteger(id)&&id>0))];
 if(!unique.length)return new Map();
 const groups=all('SELECT * FROM member_groups ORDER BY min_comments,id'),automatic=groups.filter(g=>g.kind==='automatic'),byId=new Map(groups.map(g=>[g.id,g]));
 const members=all(`SELECT m.id,m.assigned_group_id,COUNT(c.id) approved_comments,(SELECT COUNT(*) FROM posts p WHERE p.author_id=m.id AND p.status='published') published_topics FROM members m LEFT JOIN comment_entries c ON c.author_id=m.id AND c.status='approved' WHERE m.id IN (${unique.map(()=>'?').join(',')}) GROUP BY m.id`,...unique);
 return new Map(members.map(m=>{
  const total=m.approved_comments+m.published_topics;
  const rank=automatic.filter(g=>g.min_comments<=total).at(-1)||null,next=automatic.find(g=>g.min_comments>total)||null;
  return [m.id,{count:total,total,topics:m.published_topics,comments:m.approved_comments,rank,next,group:byId.get(m.assigned_group_id)||rank,remaining:next?next.min_comments-total:0}];
 }));
}
/** @returns {(import('./db-types').MemberGroupRow & {members:number})[]} */
export function groupListing(){
 const counts=new Map();
 for(const level of memberLevels(all('SELECT id FROM members').map(m=>m.id)).values())if(level.group)counts.set(level.group.id,(counts.get(level.group.id)||0)+1);
 return all("SELECT * FROM member_groups ORDER BY CASE kind WHEN 'automatic' THEN 0 ELSE 1 END,min_comments,name").map(g=>({...g,members:counts.get(g.id)||0}));
}
