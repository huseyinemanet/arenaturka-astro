import test,{after} from 'node:test';import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';import {tmpdir} from 'node:os';import {join} from 'node:path';
const dir=mkdtempSync(join(tmpdir(),'arena-partnership-test-'));process.env.DATA_DIR=dir;process.env.MEMBER_MAIL_QUEUE_KEY='a'.repeat(64);delete process.env.ARENA_SCHEMA_PREPARED;
const {db,one,run}=await import('../src/lib/db.mjs');const {writeDatabase}=await import('../src/lib/db-write.mjs');
const p=await import('../src/lib/partnerships.mjs');const f=await import('../src/lib/partnership-form.mjs');const {safeRequestUrl}=await import('../src/lib/error-log.mjs');
const realNow=Math.floor(Date.now()/1000),at=Math.floor((realNow-864000)/60)*60;
const app={service:'article',brand:'Fixture Brand',website:'https://example.test/',flexible:'1',date:'',brief:'A useful original game announcement for readers.',material_url:'',name:'Test Contact',email:'contact@example.test',budget:''};
const local=n=>new Date(n*1000+10800000).toISOString().slice(0,16);
const offer={title:'Useful sponsored game announcement',scope:'One article, no homepage visibility. Publication for at least 12 months.',material:'Original approved full article text supplied by the brand, with licensed illustrations.',terms:p.standardTerms,net:'1000,10',vat:'200,02',publish_at:local(at+7200),expires_at:local(at+3600),visible_from:'',visible_until:''};
const tx=fn=>writeDatabase(fn);let counter=0;
async function request(){return (await tx(()=>p.receiveApplication({...app,email:`contact${++counter}@example.test`},'form-'+counter,'ip-'+counter,at))).id;}
const act=(id,action,input={},time=at)=>tx(()=>p.managePartnership(id,p.requestById(id).version,action,input,'fixture-admin',time));
const enabled=v=>run("INSERT INTO settings(key,value) VALUES('partnership_sales_enabled',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",v?'1':'0');
async function quote(id,input=offer){enabled(true);assert.equal((await act(id,'quote',input)).saved,true);return p.currentQuote(p.requestById(id));}
async function pay(id,q,time=at){assert.equal((await tx(()=>p.acceptQuote(p.quoteToken(q.id),q.id,time))).saved,true);assert.equal((await act(id,'payment-link',{payment_url:'https://iyzi.link/fixture-'+id},time)).saved,true);assert.equal((await act(id,'paid',{reference:'fixture-payment-'+id,verified:'1'},time)).saved,true);}
const category=Number(run("INSERT INTO categories(name,slug) VALUES('Fixture','partnership-fixture')").lastInsertRowid),author=Number(run("INSERT INTO members(login,display_name,registered_at) VALUES('partnership-fixture','Fixture Author',1)").lastInsertRowid);
after(()=>{db.close();rmSync(dir,{recursive:true,force:true});});
test('Public validation requires relevant fields, accepts flexible dates and rejects unsafe URLs',()=>{
 assert.deepEqual(p.validateApplication(app).errors,{});assert(Number.isNaN(p.parseDate('2027-02-30T12:00')));assert(Number.isNaN(p.parseDate('2027-01-01T25:00')));for(const input of [{website:'javascript:alert(1)'},{website:'https://user:pass@example.test'},{email:'injected\n@example.test'},{brand:'x'.repeat(121)},{brief:'short'},{material_url:'http://private.test'},{flexible:'',date:'2001-01-01'}])assert(Object.keys(p.validateApplication({...app,...input}).errors).length);
 for(const u of ['https://evil.test/','https://paytr.com.evil.test/','http://iyzi.link/a','https://localhost/'])assert.equal(p.safeURL(u,{payment:true}),'');assert(p.safeURL('https://www.paytr.com/link/fixture',{payment:true}));
});
test('Application persistence is idempotent and content mismatches roll back',async()=>{
 const id=await request(),prior=one('SELECT count(*) n FROM partnership_requests').n;assert.equal((await tx(()=>p.receiveApplication({...app,email:`contact${counter}@example.test`},'form-'+counter,'ip-'+counter,at))).id,id);
 assert.equal((await tx(()=>p.receiveApplication({...app,brand:'different'},'form-'+counter,'ip-'+counter,at))).status,409);assert.equal(one('SELECT count(*) n FROM partnership_requests').n,prior);
});
test('Per-IP throttling is atomic and does not partially create requests',async()=>{
 for(let i=0;i<5;i++)assert((await tx(()=>p.receiveApplication({...app,email:`limit${i}@example.test`},'limit-'+i,'same-ip',at))).accepted);
 const before=one('SELECT count(*) n FROM partnership_requests').n;assert.equal((await tx(()=>p.receiveApplication({...app,email:'limit6@example.test'},'limit-6','same-ip',at))).status,429);assert.equal(one('SELECT count(*) n FROM partnership_requests').n,before);
});
test('Sales default closed and quote operations require the gate',async()=>{const id=await request();enabled(false);assert.equal((await act(id,'quote',offer)).status,409);assert.equal(p.currentQuote(p.requestById(id)),null);});
test('Quote snapshots calculate exact cents, are immutable and reject stale request versions',async()=>{
 const id=await request(),q=await quote(id);assert.equal(q.net,100010);assert.equal(q.total,120012);assert.throws(()=>run('UPDATE partnership_quotes SET total=total+1 WHERE id=?',q.id),/immutable/);
 assert.equal((await tx(()=>p.managePartnership(id,1,'note',{note:'stale note'},'other',at))).status,409);assert.equal(p.requestById(id).note,'');
 assert.equal((await act(id,'quote',{...offer,net:'1e3'})).status,422);
});
test('Replacing accepted quotes invalidates the old link, acceptance and payment URL',async()=>{
 const id=await request(),q=await quote(id);await tx(()=>p.acceptQuote(p.quoteToken(q.id),q.id,at));await act(id,'payment-link',{payment_url:'https://iyzi.link/old'});
 assert((await act(id,'quote',{...offer,title:'Revised scope'})).saved);assert.equal(p.quoteByToken(p.quoteToken(q.id)),undefined);assert.equal(p.requestById(id).status,'offered');assert.equal(p.requestById(id).payment_url,'');assert.equal((await act(id,'paid',{reference:'old',verified:'1'})).status,409);
});
test('Expired offers refuse acceptance, payment links and late manual payment attribution',async()=>{
 const id=await request(),q=await quote(id);assert.equal((await tx(()=>p.acceptQuote(p.quoteToken(q.id),q.id,at+4000))).status,410);await tx(()=>p.acceptQuote(p.quoteToken(q.id),q.id,at));assert.equal((await act(id,'payment-link',{payment_url:'https://iyzi.link/a'},at+4000)).status,409);
});
test('Single homepage slot conflicts while reserved, releases on expiry and survives payment',async()=>{
 const a=await request(),b=await request(),withSlot={...offer,visible_from:offer.publish_at,visible_until:local(at+10800)};const q=await quote(a,withSlot);assert.equal((await act(b,'quote',withSlot)).status,409);await pay(a,q);assert.equal((await act(b,'quote',{...withSlot,expires_at:local(at+5000)},at+4000)).status,409);
 const c=await request(),d=await request(),later={...offer,publish_at:local(at+20000),visible_from:local(at+20000),visible_until:local(at+23000)};await quote(c,later);assert((await act(d,'quote',{...later,expires_at:local(at+10000)},at+4000)).saved);
});
test('Payment requires explicit provider verification; reused payment references are rejected',async()=>{
 const a=await request(),q=await quote(a);await tx(()=>p.acceptQuote(p.quoteToken(q.id),q.id,at));await act(a,'payment-link',{payment_url:'https://iyzi.link/a'});assert.equal((await act(a,'paid',{reference:'payment-shared'})).status,422);assert((await act(a,'paid',{reference:'payment-shared',verified:'1'})).saved);
 const b=await request(),qb=await quote(b);await tx(()=>p.acceptQuote(p.quoteToken(qb.id),qb.id,at));await act(b,'payment-link',{payment_url:'https://iyzi.link/b'});assert.equal((await act(b,'paid',{reference:'payment-shared',verified:'1'})).status,409);
});
test('Sponsor drafts retain content history and DB guards prevent unpaid or premature publishing',async()=>{
 const id=await request(),q=await quote(id);assert.equal(p.createSponsorDraft(id,p.requestById(id).version,category,author,'fixture').status,409);await pay(id,q);
 const draft=p.createSponsorDraft(id,p.requestById(id).version,category,author,'fixture');assert(draft.id);assert.equal(one('SELECT excerpt FROM posts WHERE id=?',draft.id).excerpt,offer.material.slice(0,230));assert(one('SELECT 1 FROM content_revisions WHERE kind=\'post\' AND entity_id=?',draft.id));
 run("UPDATE partnership_requests SET status='accepted',paid_quote_id=NULL WHERE id=?",id);assert.throws(()=>run("UPDATE posts SET status='published' WHERE id=?",draft.id),/Sponsorlu yayın/);assert(p.publicationError(draft.id,'published'));
 run("UPDATE partnership_requests SET status='paid',paid_quote_id=? WHERE id=?",q.id,id);run("UPDATE posts SET status='published' WHERE id=?",draft.id);assert.equal(p.sponsorForPost(draft.id).brand,app.brand);
 assert.throws(()=>run('DELETE FROM posts WHERE id=?',draft.id),/FOREIGN KEY/);
});
test('Active sponsor selection respects interval, publication and refund state',async()=>{
 const id=await request(),q=await quote(id,{...offer,publish_at:local(at+39600),visible_from:local(at+39600),visible_until:local(at+43200)});await pay(id,q);const draft=p.createSponsorDraft(id,p.requestById(id).version,category,author,'fixture');run("UPDATE posts SET status='published' WHERE id=?",draft.id);
 assert.equal(p.activeSponsor(at+39599),undefined);assert.equal(p.activeSponsor(at+39601).id,draft.id);assert.equal(p.activeSponsor(at+43200),undefined);await act(id,'refund_pending',{note:'Delivery unavailable'});assert.equal(p.activeSponsor(at+39601),undefined);
});
test('Refund requires separate pending state and provider reference; paid offers cannot be rewritten',async()=>{
 const id=await request(),q=await quote(id);await pay(id,q);assert.equal((await act(id,'quote',offer)).status,409);assert.equal((await act(id,'refunded',{note:'Refunded',reference:'ref-1',verified:'1'})).status,422);assert((await act(id,'refund_pending',{note:'Service cancelled before work'})).saved);assert.equal((await act(id,'refunded',{note:'Refunded',reference:'ref-1'})).status,422);assert((await act(id,'refunded',{note:'Provider confirmed refund',reference:'ref-1',verified:'1'})).saved);assert.equal(p.requestById(id).status,'refunded');
});
test('Completion requires published article, invoice and end of visibility',async()=>{const id=await request(),q=await quote(id);await pay(id,q);assert.equal((await act(id,'complete')).status,409);const draft=p.createSponsorDraft(id,p.requestById(id).version,category,author,'fixture');run("UPDATE posts SET status='published' WHERE id=?",draft.id);await act(id,'invoice',{reference:'invoice-123'});assert((await act(id,'complete')).saved);});
test('Paid outbound links are qualified and token paths never enter application error logs',()=>{
 const html=p.sponsoredHTML('<p><a href="https://brand.example/">Brand</a><a href="/haber">Local</a></p>');assert.match(html,/rel="[^"]*sponsored/);assert.match(html,/<a href="\/haber">/);assert(!safeRequestUrl('https://arenaturka.com/is-birligi/teklif/'+p.quoteToken('fixture')).includes(p.quoteToken('fixture')));
});
test('Browser-bound CSRF purposes and deadlines cannot be interchanged',()=>{
 const b='b'.repeat(64),token=f.partnershipToken(b,'application',realNow-4);assert(f.validPartnershipToken(token,b));assert(!f.validPartnershipToken(token,'c'.repeat(64)));assert(!f.validPartnershipToken(token,b,'quote:id'));assert(!f.validPartnershipToken(f.partnershipToken(b,'application',realNow-3601),b));
});

test('Future publication is rejected even after accepted and verified payment',async()=>{
 const id=await request(),time=realNow,future={...offer,publish_at:local(time+7200),expires_at:local(time+3600)};enabled(true);assert((await act(id,'quote',future,time)).saved);const q=p.currentQuote(p.requestById(id));await pay(id,q,time);const draft=p.createSponsorDraft(id,p.requestById(id).version,category,author,'fixture');assert(draft.id);assert(p.publicationError(draft.id,'published'));assert.throws(()=>run("UPDATE posts SET status='published' WHERE id=?",draft.id),/Sponsorlu yayın/);
});
