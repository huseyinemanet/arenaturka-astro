// Optional browser acceptance test. Uses only a disposable local database/runtime.
// PLAYWRIGHT_MODULE may point at the desktop's bundled playwright/index.mjs.
import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync,rmSync,copyFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {spawn,spawnSync} from 'node:child_process';
import {createServer} from 'node:net';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright');
const root=process.cwd(),data=mkdtempSync(join(tmpdir(),'arena-albums-browser-'));
const output=resolve(process.env.ALBUM_QA_OUTPUT||join(tmpdir(),'arena-albums-browser-evidence'));mkdirSync(output,{recursive:true});
const seed=`import {run,db,DATA_DIR} from './src/lib/db.mjs';import {createHash} from 'node:crypto';import {mkdirSync,copyFileSync} from 'node:fs';
run("INSERT INTO admins(id,username,password_hash) VALUES(1,'browser-fixture','disabled')");run('INSERT INTO sessions VALUES(?,?,?,?)',createHash('sha256').update('local-album-browser').digest('hex'),1,'browser-csrf',4102444800);
run("INSERT INTO members(id,login,display_name,registered_at) VALUES(1,'album-fixture','QA',1)");run("INSERT INTO categories VALUES(1,'Oyunlar','','oyunlar')");mkdirSync(DATA_DIR+'/media',{recursive:true});
for(let id=1;id<=9;id++){const filename=String(id).padStart(24,'0')+'.webp';run('INSERT INTO media(id,filename,sha256,mime,size,created_at,alt,caption) VALUES(?,?,?,?,?,?,?,?)',id,filename,'fixture'+id,'image/webp',1,1,'GT6 fotoğraf '+id,'GT6 ekran görüntüsü '+id);copyFileSync('public/tema/images/fallback-640.webp',DATA_DIR+'/media/'+filename);}
for(let id=1;id<=2;id++)run('INSERT INTO posts(id,title,slug,content,excerpt,category_id,author_id,status,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?)',id,'GT6 test '+id,'gt6-browser-'+id,'<p>Albüm öncesindeki paragraf.</p><p>Albüm sonrasındaki paragraf.</p>','GT6 albüm testi',1,1,'draft',1,1);db.close();`;
let server,browser;
try{
 const seeded=spawnSync(process.execPath,['--input-type=module','-e',seed],{cwd:root,env:{...process.env,DATA_DIR:data},encoding:'utf8'});assert.equal(seeded.status,0,seeded.stderr);
 const listener=createServer();await new Promise(r=>listener.listen(0,'127.0.0.1',r));const port=listener.address().port;await new Promise(r=>listener.close(r));
 let serverLog='';server=spawn(process.execPath,['dist/server/entry.mjs'],{cwd:root,env:{...process.env,DATA_DIR:data,HOST:'127.0.0.1',PORT:String(port)}});server.stdout.on('data',c=>serverLog+=c);server.stderr.on('data',c=>serverLog+=c);
 for(let i=0;i<100;i++){try{if((await fetch('http://127.0.0.1:'+port+'/admin/giris')).ok)break;}catch{}if(i===99)throw new Error(serverLog);await new Promise(r=>setTimeout(r,100));}
 browser=await chromium.launch({headless:true,...(process.env.BROWSER_EXECUTABLE?{executablePath:process.env.BROWSER_EXECUTABLE}:{})});
 const context=await browser.newContext({viewport:{width:1400,height:1000}});
 // Canonical browser origin, all application requests fulfilled by loopback.
 // This preserves production Origin/CSRF enforcement without contacting production.
 await context.route('https://arenaturka.com/**',async route=>{
  const url=new URL(route.request().url());const response=await route.fetch({url:'http://127.0.0.1:'+port+url.pathname+url.search,headers:{...route.request().headers(),host:'arenaturka.com','x-forwarded-proto':'https'},maxRedirects:0});
  // Cross-document transitions are unrelated to this test and Chromium can abort
  // them during deterministic screenshots/navigation through an intercepted origin.
  if(url.pathname==='/tema/page-transitions.css')await route.fulfill({response,body:(await response.text()).replace(/navigation:\s*auto/g,'navigation: none')});else await route.fulfill({response,...(url.pathname.startsWith('/media/')?{headers:{...response.headers(),'cache-control':'no-store'}}:{})});
 });
 await context.addCookies([{name:'arena_admin',value:'local-album-browser',url:'https://arenaturka.com'}]);
 const page=await context.newPage();page.setDefaultTimeout(15000);const errors=[];page.on('pageerror',e=>errors.push(e.message));
 const hydrated=()=>page.locator('astro-island[component-url*="AlbumEditor"]:not([ssr])').waitFor({state:'attached'});
 const save=async name=>{await Promise.all([page.waitForEvent('load'),page.getByRole('button',{name,exact:true}).click()]);};
 await page.goto('https://arenaturka.com/admin/medya/albumler/yeni');await hydrated();await page.getByLabel('Albüm adı',{exact:true}).fill('GT6');
 await page.getByRole('button',{name:'Görsel ekle / Yeni görsel yükle',exact:true}).click();await page.locator('.media-picker-card').first().waitFor();
 for(let id=1;id<=8;id++)await page.locator(`[data-media-id="${id}"]`).click();await page.getByRole('button',{name:'Seçimi uygula',exact:true}).click();await page.locator('.album-editor-row').nth(7).waitFor();
 await page.locator('.album-editor-row').first().getByRole('button',{name:/aşağı taşı/}).click();assert.match(await page.locator('.album-editor-row img').first().getAttribute('src'),/000002.webp$/);await page.locator('.album-editor-row').nth(1).getByRole('button',{name:/yukarı taşı/}).click();
 await save('Kaydet');await hydrated();const albumUrl=page.url();await page.screenshot({path:join(output,'manager.png'),fullPage:true});
 await page.goto('https://arenaturka.com/admin/duzenle/1');await page.locator('#visual-editor p').first().waitFor();
 await page.evaluate(()=>{const visual=document.querySelector('#visual-editor');visual.focus();const r=document.createRange();r.setStart(visual.firstChild.firstChild,8);r.collapse(true);const s=getSelection();s.removeAllRanges();s.addRange(r);});
 await page.getByRole('button',{name:'Görsel ekle',exact:true}).click();await page.getByRole('button',{name:'Albümler',exact:true}).click();await page.getByRole('button',{name:'GT6 · 8 fotoğraf',exact:true}).click();await page.getByRole('button',{name:'Albümü ekle',exact:true}).click();
 await page.locator('#visual-editor .arena-album').waitFor();assert.equal(await page.locator('#visual-editor .arena-album-grid img').count(),6);
 const outside=await page.locator('#visual-editor').evaluate(node=>{const clone=node.cloneNode(true);clone.querySelectorAll('.arena-album').forEach(n=>n.remove());return clone.textContent.replace(/\s/g,'');});assert.equal(outside,'Albümöncesindekiparagraf.Albümsonrasındakiparagraf.');
 await page.locator('#visual-editor').focus();await page.keyboard.press('ControlOrMeta+z');await page.locator('#visual-editor .arena-album').waitFor({state:'detached'});await page.keyboard.press('ControlOrMeta+Shift+z');await page.locator('#visual-editor .arena-album').waitFor();
 await page.locator('#visual-editor .arena-album-heading').click();const beforeMove=await page.locator('#visual-editor .arena-album').evaluate(n=>[...n.parentElement.children].indexOf(n));await page.getByRole('button',{name:'Aşağı taşı',exact:true}).click();assert.equal(await page.locator('#visual-editor .arena-album').evaluate(n=>[...n.parentElement.children].indexOf(n)),beforeMove+1);await page.locator('#visual-editor').focus();await page.keyboard.press('ControlOrMeta+z');
 await page.locator('#visual-editor .arena-album-heading').click();await page.getByRole('button',{name:'Bloğu kaldır',exact:true}).click();await page.locator('#visual-editor .arena-album').waitFor({state:'detached'});await page.locator('#visual-editor').focus();await page.keyboard.press('ControlOrMeta+z');await page.locator('#visual-editor .arena-album').waitFor();
 await page.screenshot({path:join(output,'editor.png'),fullPage:true});await page.getByRole('button',{name:'HTML',exact:true}).click();const html=await page.locator('#source-editor').inputValue();assert.match(html,/arena-album-ref-/);await page.getByRole('button',{name:'Görsel',exact:true}).click();await save('Taslağı kaydet');
 await page.goto('https://arenaturka.com/admin/duzenle/2');await page.locator('#visual-editor').waitFor();await page.getByRole('button',{name:'HTML',exact:true}).click();await page.locator('#source-editor').fill(html);await save('Taslağı kaydet');
 await page.goto('https://arenaturka.com/gt6-browser-1?preview=1');await page.locator('.arena-album-grid a').nth(5).click();await page.getByText('7 / 8',{exact:true}).waitFor();await page.keyboard.press('Shift+Tab');assert(await page.locator('.arena-album-lightbox').evaluate(n=>n.contains(document.activeElement)));await page.keyboard.press('Tab');assert(await page.locator('.arena-album-lightbox').evaluate(n=>n.contains(document.activeElement)));await page.keyboard.press('ArrowRight');await page.getByText('8 / 8',{exact:true}).waitFor();await page.keyboard.press('ArrowRight');await page.getByText('1 / 8',{exact:true}).waitFor();await page.locator('.arena-album-stage>img').waitFor({state:'visible'});await page.locator('.arena-album-stage>img').evaluate(img=>Promise.all(img.getAnimations().map(a=>a.finished.catch(()=>{}))));await page.screenshot({path:join(output,'lightbox.png')});await page.keyboard.press('Escape');await page.locator('.arena-album-lightbox').waitFor({state:'detached'});
 assert.equal(await page.evaluate(()=>document.activeElement?.getAttribute('data-album-index')),'6');
 await page.goto(albumUrl);await hydrated();await page.getByRole('button',{name:'Görsel ekle / Yeni görsel yükle',exact:true}).click();await page.locator('[data-media-id="9"]').click();await page.getByRole('button',{name:'Seçimi uygula',exact:true}).click();await page.locator('.album-editor-row').nth(8).waitFor();await save('Kaydet');
 for(const id of [1,2]){await page.goto(`https://arenaturka.com/gt6-browser-${id}?preview=1`);await page.getByText('+3 fotoğraf',{exact:true}).waitFor();}
 await page.setViewportSize({width:390,height:844});await page.screenshot({path:join(output,'mobile.png'),fullPage:true});await page.locator('.arena-album-grid a').first().click();await page.keyboard.press('ArrowLeft');await page.getByText('9 / 9',{exact:true}).waitFor();
 await page.locator('.arena-album-stage').evaluate(stage=>{const a=new Touch({identifier:1,target:stage,clientX:260,clientY:200}),b=new Touch({identifier:1,target:stage,clientX:100,clientY:200});stage.dispatchEvent(new TouchEvent('touchstart',{touches:[a],bubbles:true}));stage.dispatchEvent(new TouchEvent('touchend',{changedTouches:[b],bubbles:true}));});await page.getByText('1 / 9',{exact:true}).waitFor();
 await page.getByRole('button',{name:'Kapat',exact:true}).click();await page.locator('.arena-album-lightbox').waitFor({state:'detached'});
 await page.emulateMedia({reducedMotion:'reduce'});
 const missing='999999999999999999999999.webp';const changed=spawnSync(process.execPath,['--input-type=module','-e',`import {run,db} from './src/lib/db.mjs';run('UPDATE media SET filename=? WHERE id=1',${JSON.stringify(missing)});db.close();`],{cwd:root,env:{...process.env,DATA_DIR:data},encoding:'utf8'});assert.equal(changed.status,0,changed.stderr);await page.reload();await page.locator('.arena-album-grid a').first().click();await page.getByRole('button',{name:'Yeniden dene',exact:true}).waitFor();copyFileSync('public/tema/images/fallback-640.webp',join(data,'media',missing));await page.getByRole('button',{name:'Yeniden dene',exact:true}).click();await page.locator('.arena-album-stage>img').waitFor({state:'visible'});await page.locator('.arena-album-stage').evaluate(stage=>{const a=new Touch({identifier:1,target:stage,clientX:100,clientY:200}),b=new Touch({identifier:1,target:stage,clientX:100,clientY:370});stage.dispatchEvent(new TouchEvent('touchstart',{touches:[a],bubbles:true}));stage.dispatchEvent(new TouchEvent('touchend',{changedTouches:[b],bubbles:true}));});await page.locator('.arena-album-lightbox').waitFor({state:'detached'});
 assert.deepEqual(errors,[]);console.log(JSON.stringify({ok:true,output,checks:'create/select/order/save, middle insertion, undo/redo/remove/undo, HTML roundtrip, two linked articles, keyboard wrap/focus/Escape, mobile swipe'}));
}finally{
 await browser?.close();if(server){server.kill('SIGTERM');if(server.exitCode===null)await new Promise(r=>server.once('exit',r));}rmSync(data,{recursive:true,force:true});
}
