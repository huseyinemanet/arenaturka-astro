import test,{after} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
const dir=mkdtempSync(join(tmpdir(),'arena-admin-filters-'));process.env.DATA_DIR=dir;
const {db,run}=await import('../src/lib/db.mjs');
const {loadManagementSection}=await import('../src/lib/management-section-data');
const {listComments}=await import('../src/lib/comment-moderation.mjs');
const {listAlbums}=await import('../src/lib/albums.mjs');
after(()=>{db.close();rmSync(dir,{recursive:true,force:true});});
run("INSERT INTO categories(id,name,slug) VALUES(1,'Test','test')");
const labels=['Offer 50%','player_name','path\\file','Alert!','Ordinary'];
for(let i=0;i<labels.length;i++){
 const id=i+1,label=labels[i];
 run('INSERT INTO members(id,login,display_name,registered_at) VALUES(?,?,?,1)',id,'member'+id,label);
 run("INSERT INTO posts(id,title,slug,content,category_id,author_id,status,search_text,created_at,updated_at) VALUES(?,?,?,'Body',1,1,'published',?,1,1)",id,label,'post-'+id,label.toLocaleLowerCase('tr'));
 run("INSERT INTO media(id,filename,sha256,mime,size,created_at) VALUES(?,?,?,'image/png',100,1)",id,label+'.png','hash'+id);
 run("INSERT INTO guest_comments(id,post_id,author_name,author_email,content,created_at,request_hash) VALUES(?,1,'Guest','guest@example.test',?,1,?)",id,label,'request'+id);
 run('INSERT INTO media_albums(id,name,created_at,updated_at) VALUES(?,?,1,1)',id.toString(16).padStart(32,'0'),label);
}
const load=(section:string,params:Record<string,string>={})=>loadManagementSection(section,new URL('https://arenaturka.com/admin/'+section+'?'+new URLSearchParams(params)));
test('Admin lists treat percent, underscore and backslash as literal search text',()=>{
 for(const [index,q] of ['%','_','\\','!'].entries()){
  for(const section of ['haberler','uyeler','medya','yorumlar']){
   const data=load(section,{q});assert.equal(data.total,1,section+' '+q);assert.equal(Math.abs(data.rows[0].id),index+1);
  }
  const comments=listComments(new URLSearchParams({q}));assert.equal(comments.total,1);assert.equal(comments.rows[0].id,-(index+1));
  const albums=listAlbums(q);assert.equal(albums.total,1);assert.equal(albums.items[0].name,labels[index]);
 }
});
test('Malformed page numbers never reach SQLite as fractional offsets',()=>{
 for(const section of ['haberler','uyeler','medya','yorumlar']){
  for(const value of ['1.01','1.333','NaN','Infinity','-5','0','abc']){
   const result=load(section,{sayfa:value});assert.ok(Number.isInteger(result.page),section+' '+value);
  }
 }
});
test('News with identical timestamps has the same stable order as draft selection',()=>{
 assert.deepEqual(load('haberler').rows.map(row=>row.id),[5,4,3,2,1]);
 run("UPDATE posts SET status='draft'");
 const draft=load('haberler',{durum:'draft'});
 assert.deepEqual(draft.rows.map(row=>row.id),draft.draftSelection.map(row=>row.id));
});
