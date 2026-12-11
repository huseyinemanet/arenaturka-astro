import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
const dir=mkdtempSync(join(tmpdir(),'arena-member-list-'));
process.env.DATA_DIR=dir;
const {db,run}=await import('../src/lib/db.mjs');
const {loadManagementSection}=await import('../src/lib/management-section-data');
test('Only actual administrators precede members; ranks do not change grouping',()=>{
 try{
  run("INSERT INTO member_groups(id,name,kind,color) VALUES(100,'Moderatör','manual','#123456'),(101,'Destekçi','manual','#123456')");
  for(let id=1;id<=25;id++)run("INSERT INTO members(id,login,display_name,email,registered_at,role,source_active,assigned_group_id) VALUES(?,?,?,?,?,?,1,?)",id,'member'+id,'Test '+id,'test'+id+'@example.test',id,id===1?'admin':'member',id===2?100:id===3?101:null);
  const first=loadManagementSection('uyeler',new URL('http://localhost/admin/uyeler'));
  assert.equal(first.rows[0].id,1);
  assert(first.rows[0].is_management);
  assert.equal(loadManagementSection('uyeler',new URL('http://localhost/admin/uyeler?q=Test%202')).rows.find(m=>m.id===2).is_management,0);
  assert(first.rows.slice(1).every(m=>!m.is_management));
  const second=loadManagementSection('uyeler',new URL('http://localhost/admin/uyeler?sayfa=2'));
  assert(second.rows.every(m=>!m.is_management));
  assert.equal(new Set([...first.rows,...second.rows].map(m=>m.id)).size,25);
  const search=loadManagementSection('uyeler',new URL('http://localhost/admin/uyeler?q=Test%202'));
  assert.equal(search.rows[0].id,25);
  assert(search.rows.slice(1).every(m=>!m.is_management));
  const supporter=loadManagementSection('uyeler',new URL('http://localhost/admin/uyeler?q=Test%203'));
  assert.equal(supporter.rows[0].is_management,0);
 }finally{db.close();rmSync(dir,{recursive:true,force:true});}
});
