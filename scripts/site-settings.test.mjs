import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
const dir=mkdtempSync(join(tmpdir(),'arena-settings-'));process.env.DATA_DIR=dir;
const {db,one,run}=await import('../src/lib/db.mjs');
const {settingFields,sectionFields,settingsSections,siteSetting,validateSettings,saveSettings,submitSettings,commentAvailability}=await import('../src/lib/site-settings.mjs');
const {POST:manage}=await import('../src/pages/api/manage.ts');
const {POST:comment}=await import('../src/pages/yorum-gonder.ts');
const {commentFormToken}=await import('../src/lib/guest-comments.mjs');
const {nativeComments,nativePage}=await import('../src/lib/theme.mjs');
const origin='https://arenaturka.com';
const form=values=>{const f=new FormData();for(const [k,v] of Object.entries(values))f.set(k,v);return f;};
const save=(values,admin={csrf:'valid'})=>manage({request:new Request(origin+'/api/manage',{method:'POST',body:form({action:'save-settings',csrf:'valid',...values})}),locals:{admin},redirect:(path,status)=>new Response(null,{status,headers:{Location:path}})});
run("INSERT INTO members(id,login,display_name,registered_at) VALUES(1,'test','Test',1)");run("INSERT INTO categories VALUES(1,'Test','','test')");run("INSERT INTO posts(id,title,slug,content,category_id,author_id,created_at,updated_at) VALUES(1,'Test','test','Body',1,1,1,1)");
const post={id:1,slug:'test',comment_count:0};
const send=()=>comment({request:new Request(origin+'/yorum-gonder',{method:'POST',headers:{Origin:origin,Accept:'application/json'},body:form({post_id:1,token:commentFormToken(1,Math.floor(Date.now()/1000)-3),name:'Test',email:'test@example.test',comment:'A'.repeat(101)})}),url:new URL(origin+'/yorum-gonder')});
const sectionForm=(section,overrides={})=>form({settings_section:section,...Object.fromEntries(sectionFields(section).map(field=>[field.name||field.key,siteSetting(field.key)])),...overrides});
test('section saves isolate fields, retain invalid input and reject CSRF or protected writes',async()=>{
 assert.equal(settingFields.length,42);assert.equal(settingsSections.length,7);assert.equal(siteSetting('admin_page_size'),'20');assert.equal(siteSetting('member_registration_enabled'),'0');
 assert.equal((await save({title:'Changed'},null)).status,403);assert.equal((await save({title:'Changed'},{csrf:'wrong'})).status,403);
 for(const [section,invalid] of [['genel',{title:''}],['genel',{title:'a'.repeat(101)}],['okuma',{admin_page_size:'200'}],['okuma',{related_count:'25'}],['okuma',{related_count:'0'}],['okuma',{related_columns:'5'}],['okuma',{related_speed:'1'}],['okuma',{related_title:''}],['tartisma',{comment_interval:'59'}],['tartisma',{comment_max_length:'100.5'}],['tartisma',{comment_hourly_limit:'6'}],['tartisma',{comments_enabled:'yes'}],['yazma',{default_category_id:'999'}],['medya',{upload_max_mb:'16'}]])assert(validateSettings(sectionForm(section,invalid)).error);
 const invalid=sectionForm('genel',{title:'Must not persist',home_title:''});invalid.set('csrf','valid');const rejected=submitSettings(invalid,{csrf:'valid'},'genel');assert.equal(rejected.status,400);assert.equal(rejected.values.site_title,'Must not persist');assert(rejected.errors.home_title);assert.equal(siteSetting('site_title'),'ArenaTurka');
 for(const extras of [{admin_page_size:'50'},{site_env:'production'},{comment_secret:'attacker'}])assert(validateSettings(sectionForm('genel',extras)).error);
 const valid=sectionForm('genel',{title:'Updated',footer_note:''});const response=await save(Object.fromEntries(valid));assert.equal(response.status,303);assert.equal(response.headers.get('location'),'/admin/ayarlar?kaydedildi=1');
 assert.equal(siteSetting('site_title'),'Updated');assert.equal(siteSetting('footer_note'),'');assert.equal(siteSetting('admin_page_size'),'20');assert.equal(siteSetting('home_title'),settingFields[1].default);assert(!one("SELECT * FROM settings WHERE key='site_env'"));
 assert.equal(siteSetting('default_category_id'),'1');assert.equal(submitSettings(sectionForm('okuma'),{csrf:'valid'},'genel').status,403);
 const duplicate=sectionForm('okuma');duplicate.append('admin_page_size','50');assert(validateSettings(duplicate).errors.admin_page_size);
 saveSettings({footer_note:'<img src=x onerror=alert(1)>',copyright_name:'<script>'});const html=nativePage('about',[],{content:'Hello'});assert(html.includes('&lt;img'));assert(!html.includes('<img src=x'));assert(html.includes('&lt;script&gt;'));
});
test('comment preferences control forms and direct submissions while retaining moderation',async()=>{
 saveSettings({comments_enabled:'0'});assert(!nativeComments(post,[]).includes('public-comment-form'));assert.equal((await send()).status,403);
 saveSettings({comments_enabled:'1',guest_comments_enabled:'0'});assert(nativeComments(post,[]).includes('Yorum yapmak için'));assert.equal((await send()).status,403);assert(nativeComments(post,[],1,{display_name:'Member',email:'m@example.test'}).includes('public-comment-form'));
 saveSettings({guest_comments_enabled:'1',comment_max_length:'100'});assert(nativeComments(post,[]).includes('maxlength="100"'));assert.equal((await send()).status,400);
 saveSettings({comment_max_length:'5000'});assert.equal((await send()).status,202);assert.equal(one('SELECT status FROM guest_comments').status,'pending');
 saveSettings({comment_interval:'120',comment_hourly_limit:'1'});run('UPDATE comment_limits SET last_at=?',Math.floor(Date.now()/1000)-90);
 const request=new Request(origin+'/yorum-gonder',{method:'POST',headers:{Origin:origin,Accept:'application/json'},body:form({post_id:1,token:commentFormToken(1,Math.floor(Date.now()/1000)-3),name:'Test',email:'test@example.test',comment:'Different valid comment'})});assert.equal((await comment({request,url:new URL(request.url)})).status,429);
});
test('comment age closes exactly on the publication boundary and link limits reject direct POSTs',async()=>{
 saveSettings({comments_enabled:'1',guest_comments_enabled:'1',comment_close_days:'2',comment_link_limit:'0'});
 assert.equal(commentAvailability({created_at:100},null,100+2*86400-1).open,true);assert.equal(commentAvailability({created_at:100},null,100+2*86400).open,false);
 assert(!nativeComments({...post,created_at:1},[]).includes('public-comment-form'));assert.equal((await send()).status,403);
 saveSettings({comment_close_days:'0'});assert(commentAvailability({created_at:1},null).open);
 const request=new Request(origin+'/yorum-gonder',{method:'POST',headers:{Origin:origin,Accept:'application/json'},body:form({post_id:1,token:commentFormToken(1,Math.floor(Date.now()/1000)-3),name:'Test',email:'link@example.test',comment:'https://example.test'})});
 assert.equal((await comment({request,url:new URL(request.url)})).status,400);
});
test('configured media limit rejects oversized uploads on the server before contacting storage',async()=>{
 saveSettings({upload_max_mb:'1'});const data=form({action:'upload-media',csrf:'valid'});data.set('file',new File([new Uint8Array(1024*1024+1)],'too-big.png',{type:'image/png'}));
 const response=await manage({request:new Request(origin+'/api/manage',{method:'POST',headers:{Accept:'application/json'},body:data}),locals:{admin:{csrf:'valid'}}});assert.equal(response.status,400);assert.match((await response.json()).error,/1 MB/);
});
test.after(()=>{db.close();rmSync(dir,{recursive:true,force:true});});
test('page cache switch defaults to off, is a plain checkbox in the general section and saves 0/1 only',()=>{
 const field=settingFields.find(f=>f.key==='html_cache_enabled');assert(field);assert.equal(field.type,'checkbox');assert.equal(field.default,'0');
 assert(sectionFields('genel').some(f=>f.key==='html_cache_enabled'));
 assert.equal(siteSetting('html_cache_enabled'),'0');
 const form=new FormData();form.set('settings_section','genel');
 const on=validateSettings(Object.assign(new FormData(),{}),'genel');assert(on.values.html_cache_enabled==='0');
 const bad=new FormData();bad.set('settings_section','genel');bad.append('html_cache_enabled','2');assert(validateSettings(bad,'genel').errors.html_cache_enabled);
});

test('performance preferences validate, save in their section, and invalidate cached HTML',()=>{
 const data=sectionForm('performans',{public_font_loading:'always',defer_tracking_script:'1'});
 data.set('csrf','valid');
 assert(validateSettings(sectionForm('performans',{public_font_loading:'unknown'})).errors.public_font_loading);
 const before=one('SELECT generation FROM html_invalidation WHERE id=1').generation;
 assert.equal(submitSettings(data,{csrf:'valid'},'performans').saved,true);
 assert.equal(siteSetting('public_font_loading'),'always');
 assert.equal(siteSetting('defer_tracking_script'),'1');
 assert(one('SELECT generation FROM html_invalidation WHERE id=1').generation>before);
});

test('site images accept library assets, reject arbitrary URLs, and preserve article cover precedence',async()=>{
 const {sharingImage}=await import('../src/lib/seo.mjs');
 const keys=['site_favicon_light','site_favicon_dark','site_social_image','site_touch_icon'];
 run("INSERT INTO media(filename,sha256,mime,size,created_at) VALUES('site-brand.png','site-brand-hash','image/png',100,1)");
 const before=Object.fromEntries(keys.map(key=>[key,siteSetting(key)]));
 for(const key of keys){
  const invalid=sectionForm('genel',{[key]:'https://example.test/unmanaged.png'});
  invalid.set('csrf','valid');
  assert.equal(submitSettings(invalid,{csrf:'valid'},'genel').status,400);
  assert.equal(siteSetting(key),before[key]);
 }
 const fields=sectionForm('genel',Object.fromEntries(keys.map(key=>[key,'/media/site-brand.png'])));
 fields.set('csrf','valid');
 assert.equal(submitSettings(fields,{csrf:'valid'},'genel').saved,true);
 assert.equal(sharingImage('/',{post:null}),origin+'/media/site-brand.png');
 assert.equal(sharingImage('/test',{post:{cover:origin+'/cover.webp'}}),origin+'/cover.webp');
 const reset=sectionForm('genel',Object.fromEntries(keys.map(key=>[key,''])));
 reset.set('csrf','valid');
 assert.equal(submitSettings(reset,{csrf:'valid'},'genel').saved,true);
 assert.equal(sharingImage('/',{post:null}),origin+'/tema/images/fallback-1280.webp');
});
