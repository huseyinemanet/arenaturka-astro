import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
const dir=mkdtempSync(join(tmpdir(),'arena-update-member-'));process.env.DATA_DIR=dir;
const {db,one,run}=await import('../src/lib/db.mjs');
const {createMember,updateMember:writeMember}=await import('../src/lib/create-member.mjs');
const {memberIdentityVersion}=await import('../src/lib/member-identity.mjs');
const updateMember=input=>writeMember({...input,version:memberIdentityVersion(Number(input.id))});
const {memberForGoogle}=await import('../src/lib/member-auth.mjs');
const first=createMember({login:'edit_player',display_name:'Edit Player',email:'edit@gmail.com'},100).id;
const second=createMember({login:'other_player',display_name:'Other Player',email:'other@gmail.com'},200).id;
const input={id:first,login:'edit_player',display_name:'Changed Name',email:'edit@gmail.com'};
run("UPDATE members SET role='admin' WHERE id=?",first);
run('INSERT INTO google_accounts VALUES(?,?,?)','original-sub',first,100);
run('INSERT INTO member_sessions VALUES(?,?,?,?)','session-token',first,'csrf',999999);
test('Updates only member fields; keeps role, registration and linked sessions for unchanged email',()=>{
 assert.equal(updateMember({...input,role:'member',registered_at:999}).status,403);
 assert.equal(one('SELECT display_name FROM members WHERE id=?',first).display_name,'Edit Player');
 assert.equal(updateMember({...input,registered_at:999}).saved,true);
 const m=one('SELECT * FROM members WHERE id=?',first);assert.equal(m.display_name,'Changed Name');assert.equal(m.role,'admin');assert.equal(m.registered_at,100);assert.equal(one('SELECT COUNT(*) n FROM member_sessions WHERE member_id=?',first).n,1);
});
test('Rejects duplicate identity, missing members and invalid groups without changing existing row',()=>{
 assert.equal(updateMember({...input,login:'OTHER_PLAYER'}).status,409);
 assert.equal(updateMember({...input,email:'OTHER@gmail.com'}).status,409);
 assert.equal(updateMember({...input,id:99999}).status,404);
 for(const patch of [{id:0},{login:'../bad'},{email:'bad'},{display_name:' '},{group_id:-1},{group_id:99999}])assert.equal(updateMember({...input,...patch}).status,400);
 assert.equal(one('SELECT display_name FROM members WHERE id=?',first).display_name,'Changed Name');
});
test('Email change revokes the old Google identity and sessions, and permits the new verified identity',()=>{
 assert.equal(updateMember({...input,email:'new@gmail.com'}).saved,true);
 assert.equal(one('SELECT COUNT(*) n FROM google_accounts WHERE member_id=?',first).n,0);assert.equal(one('SELECT COUNT(*) n FROM member_sessions WHERE member_id=?',first).n,0);
 assert.equal(memberForGoogle({sub:'original-sub',email:'edit@gmail.com',email_verified:true}),null);
 assert.equal(memberForGoogle({sub:'new-sub',email:'new@gmail.com',email_verified:true}).id,first);
});
test('Allows blank legacy email and unchanged short login while validating new handles',()=>{
 run("UPDATE members SET login='X',email='' WHERE id=?",second);
 assert.equal(updateMember({id:second,login:'X',display_name:'Legacy name',email:''}).saved,true);
 assert.equal(updateMember({id:second,login:'Y',display_name:'Legacy name',email:''}).status,400);
});
test('Only manual groups can be assigned, including reset to automatic rank',()=>{
 const id=Number(run("INSERT INTO member_groups(name,kind,color) VALUES('Edit group','manual','#64748b')").lastInsertRowid);
 const base={...input,email:'new@gmail.com'};
 assert.equal(updateMember({...base,group_id:id}).saved,true);assert.equal(one('SELECT assigned_group_id FROM members WHERE id=?',first).assigned_group_id,id);
 const automatic=one("SELECT id FROM member_groups WHERE kind='automatic' LIMIT 1").id;assert.equal(updateMember({...base,group_id:automatic}).status,400);
 assert.equal(updateMember({...base,group_id:0}).saved,true);assert.equal(one('SELECT assigned_group_id FROM members WHERE id=?',first).assigned_group_id,null);
});
test.after(()=>{db.close();rmSync(dir,{recursive:true,force:true});});

test('Admin identity edits respect reserved handles, preserve profile redirects and invalidate pending approvals',()=>{
 const a=createMember({login:'admin_edit_a',display_name:'Admin Edit A',email:'admin-edit-a@example.com'},300).id;
 const b=createMember({login:'admin_edit_b',display_name:'Admin Edit B',email:'admin-edit-b@example.com'},300).id;
 run('INSERT INTO member_login_history VALUES(?,?)','reserved_handle',b);
 const base={id:a,login:'admin_edit_a',display_name:'Admin Edit A',email:'admin-edit-a@example.com'};
 assert.equal(updateMember({...base,login:'RESERVED_HANDLE'}).status,409);
 assert.equal(createMember({login:'reserved_handle',display_name:'Reserved',email:'reserved@example.com'}).status,409);
 run('INSERT INTO member_sessions VALUES(?,?,?,?)','admin-edit-session',a,'test-csrf',0);
 run("INSERT INTO member_auth_tokens VALUES('admin-edit-reset','reset',?,?, '{}',9999999999)",a,base.email);
 run("INSERT INTO member_account_actions VALUES('admin-edit-action',?,'admin-edit-session','username','current',?,'admin_edit_a','next_handle',9999999999)",a,base.email);
 assert.equal(updateMember({...base,login:'admin_edit_renamed'}).saved,true);
 assert.equal(one('SELECT member_id FROM member_login_history WHERE login=?','admin_edit_a').member_id,a);
 for(const table of ['member_sessions','member_auth_tokens','member_account_actions'])assert.equal(one('SELECT COUNT(*) n FROM '+table+' WHERE member_id=?',a).n,0);
 assert.equal(updateMember({...base,login:'admin_edit_renamed',email:'changed-admin@example.com'}).saved,true);
});
