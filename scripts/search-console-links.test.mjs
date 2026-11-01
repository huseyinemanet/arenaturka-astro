import test,{after} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
const dir=mkdtempSync(join(tmpdir(),'search-links-'));process.env.DATA_DIR=dir;
const {db}=await import('../src/lib/db.mjs');
const {searchPageEditUrl}=await import('../src/lib/search-console-links.mjs');
after(()=>{db.close();rmSync(dir,{recursive:true,force:true});});
db.exec("INSERT INTO members(id,login,display_name,registered_at) VALUES(1,'fixture','Fixture',1);INSERT INTO categories(id,name,slug) VALUES(1,'Fixture','fixture');INSERT INTO posts(id,title,slug,content,category_id,author_id,status,created_at,updated_at) VALUES(123,'Fixture','test-haber','Body',1,1,'published',1,1)");
test('Canonical and old article URLs resolve to the existing editor without changing report metrics',()=>{
 for(const url of ['https://arenaturka.com/test-haber','https://arenaturka.com/test-haber?utm_source=google','https://arenaturka.com/yazi/test-haber','https://arenaturka.com/index.php?topic=123.0'])assert.equal(searchPageEditUrl(url),'/admin/duzenle/123');
});
test('Non-article, missing and foreign URLs never become editor links',()=>{
 for(const url of ['https://arenaturka.com/','https://arenaturka.com/haberler','https://arenaturka.com/missing','https://evil.test/test-haber','javascript:alert(1)','https://arenaturka.com:8080/test-haber'])assert.equal(searchPageEditUrl(url),null,url);
});
