import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
const dir=mkdtempSync(join(tmpdir(),'arena-create-member-'));process.env.DATA_DIR=dir;
const {db,one,run}=await import('../src/lib/db.mjs');
const {createMember}=await import('../src/lib/create-member.mjs');
const input={login:'new_player',display_name:'Yeni Oyuncu',email:'NEW.PLAYER@gmail.com'};
test('Creates active normal member, normalizes email and ignores privilege fields',()=>{
 const result=createMember({...input,role:'admin',source_active:0,id:1},12345);assert.equal(result.saved,true);
 const member=one('SELECT * FROM members WHERE id=?',result.id);assert.equal(member.role,'member');assert.equal(member.source_active,1);assert.equal(member.email,'new.player@gmail.com');assert.equal(member.registered_at,12345);assert.equal(member.assigned_group_id,null);
});
test('Rejects case-insensitive login/email duplicates and invalid fields without creating rows',()=>{
 const count=one('SELECT COUNT(*) n FROM members').n;
 assert.equal(createMember({...input,login:'NEW_PLAYER',email:'other@gmail.com'}).status,409);
 assert.equal(createMember({...input,login:'other_player'}).status,409);
 for(const patch of [{login:'../invalid'},{login:'a'},{email:'bad'},{display_name:' '},{group_id:-1},{group_id:999999},{group_id:1.5}])assert.equal(createMember({...input,login:'another_player',email:'another@gmail.com',...patch}).status,400);
 assert.equal(one('SELECT COUNT(*) n FROM members').n,count);
});
test('Accepts manual group only; automatic ranks remain derived',()=>{
 const automatic=one("SELECT id FROM member_groups WHERE kind='automatic' LIMIT 1").id;
 assert.equal(createMember({...input,login:'rank_player',email:'rank@gmail.com',group_id:automatic}).status,400);
 const group=Number(run("INSERT INTO member_groups(name,kind,color) VALUES('Test manual','manual','#64748b')").lastInsertRowid);
 const result=createMember({...input,login:'group_player',email:'group@gmail.com',group_id:group});assert.equal(result.saved,true);assert.equal(one('SELECT assigned_group_id FROM members WHERE id=?',result.id).assigned_group_id,group);
});
test.after(()=>{db.close();rmSync(dir,{recursive:true,force:true});});
