import {db,one,all,run} from './db.mjs';
const defaults=[['Yeni Üye','#64748b',0],['Katılımcı','#0284c7',10],['Deneyimli Üye','#7c3aed',50],['Kıdemli Üye','#c2410c',100],['Efsane Üye','#047857',500]];
export function importMemberGroups(source,{apply=false}={}){
 if(source?.format!=='smf-member-groups-v1'||!Array.isArray(source.groups)||!source.groups.length||!Array.isArray(source.members)||!source.members.length)throw new Error('Invalid source snapshot');
 const integer=(v,min=0)=>{const n=Number(v);if(!Number.isSafeInteger(n)||n<min||String(v).trim()==='')throw new Error('Invalid source integer');return n;};
 const groups=source.groups.map(g=>({id:integer(g.ID_GROUP,1),name:String(g.groupName||'').trim(),minimum:integer(g.minPosts,-1),color:String(g.onlineColor||'').trim()}));
 if(new Set(groups.map(g=>g.id)).size!==groups.length||new Set(groups.map(g=>g.name.toLowerCase())).size!==groups.length||groups.some(g=>!g.name||g.name.length>60||g.color&&!/^#[a-f0-9]{6}$/i.test(g.color)))throw new Error('Invalid or duplicate source groups');
 const byId=new Map(groups.map(g=>[g.id,g])),members=source.members.map(m=>({id:integer(m.ID_MEMBER,1),login:String(m.memberName),primary:integer(m.ID_GROUP),postGroup:integer(m.ID_POST_GROUP),additional:String(m.additionalGroups||'').trim()}));
 if(new Set(members.map(m=>m.id)).size!==members.length)throw new Error('Duplicate source member');
 // This source currently has no secondary memberships. Refuse unexpected ones rather than silently dropping them.
 for(const m of members){
  const target=one('SELECT login FROM members WHERE id=?',m.id);
  if(!target||target.login!==m.login)throw new Error('Source member identity mismatch: '+m.id);
  if(m.additional)throw new Error('Secondary group memberships require explicit migration support: '+m.id);
  if(m.primary&&(!byId.has(m.primary)||byId.get(m.primary).minimum!==-1))throw new Error('Invalid primary group for member: '+m.id);
  if(m.postGroup&&(!byId.has(m.postGroup)||byId.get(m.postGroup).minimum<0))throw new Error('Invalid source rank for member: '+m.id);
 }
 const report={applied:apply,source_groups:groups.length,automatic:groups.filter(g=>g.minimum>=0).length,manual:groups.filter(g=>g.minimum===-1).length,members_checked:members.length,special_assignments:members.filter(m=>m.primary).length,additional_assignments:0,removed_defaults:0};
 db.exec('BEGIN IMMEDIATE');
 try{
  if(!one('SELECT COUNT(*) n FROM member_group_sources').n){
   // Remove only untouched generated defaults. Custom definitions are never erased.
   for(const [name,color,minimum] of defaults){
    const g=one("SELECT id FROM member_groups WHERE name=? AND color=? AND kind='automatic' AND min_comments=? AND description=''",name,color,minimum);
    if(g){if(one('SELECT id FROM members WHERE assigned_group_id=?',g.id))throw new Error('A generated rank has a manual assignment');run('DELETE FROM member_groups WHERE id=?',g.id);report.removed_defaults++;}
   }
  }
  const mappings=new Map();
  for(const g of groups){
   const kind=g.minimum===-1?'manual':'automatic',minimum=g.minimum<0?null:g.minimum;
   let target=one('SELECT g.* FROM member_group_sources s JOIN member_groups g ON g.id=s.group_id WHERE s.source_group_id=?',g.id);
   if(target&&target.kind!==kind)throw new Error('Imported group type conflict: '+g.id);
   const conflict=one("SELECT id FROM member_groups WHERE (name=? COLLATE NOCASE OR (?='automatic' AND kind='automatic' AND min_comments=?)) AND id!=?",g.name,kind,minimum,target?.id||0);
   if(conflict)throw new Error('Existing Astro group conflicts with source group: '+g.id);
   // Empty forum colors inherit the existing neutral badge color.
   const color=g.color||'#64748b';
   if(target)run('UPDATE member_groups SET name=?,color=?,min_comments=? WHERE id=?',g.name,color,minimum,target.id);
   else{const id=Number(run('INSERT INTO member_groups(name,kind,color,min_comments) VALUES(?,?,?,?)',g.name,kind,color,minimum).lastInsertRowid);run('INSERT INTO member_group_sources VALUES(?,?)',g.id,id);target={id};}
   mappings.set(g.id,target.id);
  }
  for(const m of members)run('UPDATE members SET assigned_group_id=? WHERE id=?',m.primary?mappings.get(m.primary):null,m.id);
  const violations=all('PRAGMA foreign_key_check');if(violations.length)throw new Error('Foreign key verification failed');
  db.exec(apply?'COMMIT':'ROLLBACK');return report;
 }catch(error){db.exec('ROLLBACK');throw error;}
}
