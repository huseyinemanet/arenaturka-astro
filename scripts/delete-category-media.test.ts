import test,{beforeEach,after} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,writeFileSync,existsSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
const dir=mkdtempSync(join(tmpdir(),'arena-delete-media-'));process.env.DATA_DIR=dir;
const {db,one,run}=await import('../src/lib/db.mjs');
const {deleteCategory}=await import('../src/lib/delete-content.mjs');
const {deleteMedia,mediaReferenceKey}=await import('../src/lib/delete-media.mjs');
const {POST}=await import('../src/pages/api/manage');
after(()=>{db.close();rmSync(dir,{recursive:true,force:true});});
beforeEach(()=>{
 for(const table of ['comments','guest_comments','posts','members','categories','media','settings'])run('DELETE FROM '+table);
 run("INSERT INTO members(id,login,display_name,registered_at) VALUES(1,'one','Bir',1)");
 run("INSERT INTO categories(id,name,slug) VALUES(1,'Bir','bir'),(2,'İki','iki'),(3,'Boş','bos')");
 run("INSERT INTO settings VALUES('default_category_id','1')");
 run("INSERT INTO posts(id,title,slug,content,category_id,author_id,status,created_at,updated_at) VALUES(1,'Haber','haber','Test',1,1,'draft',1,1),(2,'Arşiv','arsiv','Test',1,1,'archived',1,1)");
 run("INSERT INTO media(id,filename,sha256,mime,size,created_at,original_url,cloudinary_url) VALUES(1,'shared.png','hash','image/png',1,1,'https://old.test/example.jpg','https://res.cloudinary.com/dr0lghkx2/image/upload/v123/arena/example.jpg')");
});
const post=async(fields:Record<string,string>,admin:any={auth_kind:'member',member_id:1,role:'admin',csrf:'valid'})=>{const data=new FormData();for(const [k,v]of Object.entries(fields))data.set(k,v);return POST({request:new Request('https://arenaturka.com/api/manage',{method:'POST',body:data,headers:{Accept:'application/json'}}),locals:{admin},redirect:(location:string,status:number)=>new Response(null,{status,headers:{location}})} as any);};
test('Category and media deletion require admin, CSRF, consent and valid IDs',async()=>{
 for(const action of ['delete-category','delete-media']){
  for(const [fields,admin,status] of [[{auth_kind:'member',member_id:1,role:'admin',csrf:'valid',confirm:'yes'},null,403],[{csrf:'wrong',confirm:'yes'},{auth_kind:'member',member_id:1,role:'admin',csrf:'valid'},403],[{auth_kind:'member',member_id:1,role:'admin',csrf:'valid'},{auth_kind:'member',member_id:1,role:'admin',csrf:'valid'},400],[{auth_kind:'member',member_id:1,role:'admin',csrf:'valid',confirm:'yes',id:'-1'},{auth_kind:'member',member_id:1,role:'admin',csrf:'valid'},400]] as any[]){assert.equal((await post({action,id:'1',...fields},admin)).status,status);}
 }
 assert.equal(one('SELECT COUNT(*) n FROM media').n,1);
});
test('Category transfers all article statuses, updates default and preserves the last category',async()=>{
 for(const target of [0,1,999,-1])assert.equal(deleteCategory(1,target).status,400);
 assert.equal(deleteCategory(3).deleted,true);
 const response=await post({action:'delete-category',id:'1',transfer_category_id:'2',csrf:'valid',confirm:'yes'});assert.equal(response.status,200);assert.equal((await response.json()).location,'/admin/kategoriler');
 assert.equal(one('SELECT COUNT(*) n FROM posts WHERE category_id=2').n,2);
 assert.equal(one("SELECT value FROM settings WHERE key='default_category_id'").value,'2');
 assert.equal(deleteCategory(2).status,409);assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(),[]);
});
test('Category transfer rolls back on failure',()=>{
 db.exec("CREATE TRIGGER reject_category BEFORE DELETE ON categories BEGIN SELECT RAISE(ABORT,'test'); END");
 try{assert.throws(()=>deleteCategory(1,2));assert.equal(one('SELECT category_id FROM posts WHERE id=1').category_id,1);assert.equal(one("SELECT value FROM settings WHERE key='default_category_id'").value,'1');}finally{db.exec('DROP TRIGGER reject_category');}
});
test('Media usage guard includes covers, all statuses, variants, aliases, comments and site images',()=>{
 const variants=['/media/shared.png','https://arenaturka.com/media/shared.png','https://old.test/example.jpg','https://res.cloudinary.com/dr0lghkx2/image/upload/c_limit,w_640,f_webp,q_auto:good/v456/arena/example.webp'];
 for(const url of variants){run('UPDATE posts SET content=? WHERE id=1','<img src="'+url+'">');assert.equal(deleteMedia(1).status,409,url);}
 run("UPDATE posts SET content='Test',cover='/media/shared.png' WHERE id=1");assert.equal(deleteMedia(1).status,409);run('UPDATE posts SET cover=NULL');
 run("INSERT INTO media(filename,sha256,mime,size,created_at,cloudinary_url) SELECT 'alias.png','hash','image/png',1,1,cloudinary_url FROM media WHERE id=1");
 run("INSERT INTO comments(id,post_id,author_id,author_name,content,created_at) VALUES(1,1,1,'Bir','<img src=\"/media/alias.png\">',1)");assert.equal(deleteMedia(1).status,409);run('DELETE FROM comments');
 run("INSERT INTO guest_comments(id,post_id,author_name,content,created_at,request_hash) VALUES(1,1,'Bir','<img src=\"/media/shared.png\">',1,'test')");assert.equal(deleteMedia(1).status,409);run('DELETE FROM guest_comments');
 run("INSERT INTO settings(key,value) VALUES('test_site_image','/media/shared.png')");assert.equal(deleteMedia(1).status,409);
});
test('Unused media removes only its library record and preserves files and other records',async()=>{
 const file=join(dir,'shared.png');writeFileSync(file,'retained');
 run("UPDATE posts SET content='<img src=\"https://old.test/example-other.jpg\">'");
 assert.notEqual(mediaReferenceKey('https://old.test/example.jpg'),mediaReferenceKey('https://old.test/example-other.jpg'));
 const response=await post({action:'delete-media',id:'1',csrf:'valid',confirm:'yes'});assert.equal(response.status,200);assert.equal((await response.json()).location,'/admin/medya');
 assert.equal(existsSync(file),true);assert.equal(one('SELECT id FROM media WHERE id=1'),undefined);assert.equal(one('SELECT COUNT(*) n FROM posts').n,2);assert.equal(deleteMedia(1).status,404);
});

test('Production and former staging media hosts share the same asset identity',()=>{
 const key=mediaReferenceKey('/media/shared.png');
 for(const host of ['arenaturka.com','www.arenaturka.com'])assert.equal(mediaReferenceKey('https://'+host+'/media/shared.png'),key);
 assert.notEqual(mediaReferenceKey('https://external.example/media/shared.png'),key);
});
