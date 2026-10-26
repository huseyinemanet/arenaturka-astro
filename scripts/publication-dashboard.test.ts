import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
const dir=mkdtempSync(join(tmpdir(),'arena-publication-chart-'));
process.env.DATA_DIR=dir;
const {db,run}=await import('../src/lib/db.mjs');
const {loadManagementDashboard}=await import('../src/lib/management-data/dashboard');
test('Publication history counts published articles only and returns months in calendar order',()=>{
 try{
  assert.deepEqual(loadManagementDashboard().months.map(m=>({...m})),[]);
  run("INSERT INTO members(id,login,display_name,registered_at) VALUES(1,'test','Test',1)");
  run("INSERT INTO categories(id,name,description,slug) VALUES(1,'Test','','test')");
  for(const [id,date,status] of [[1,'2026-09-01','published'],[2,'2026-10-01','published'],[3,'2026-10-02','published'],[4,'2026-10-03','draft'],[5,'2026-10-04','archived']] as const){
   run('INSERT INTO posts(id,title,slug,content,status,created_at,updated_at,category_id,author_id) VALUES(?,?,?,?,?,?,1,1,1)',id,'Test '+id,'test-'+id,'Test',status,Date.parse(date+'T12:00:00Z')/1000);
  }
  assert.deepEqual(loadManagementDashboard().months.map(m=>({...m})),[{month:'2026-09',n:1},{month:'2026-10',n:2}]);
 }finally{db.close();rmSync(dir,{recursive:true,force:true});}
});
