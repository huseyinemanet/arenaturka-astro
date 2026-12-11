import {test,after} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
const dir=mkdtempSync(join(tmpdir(),'arena-polls-test-'));process.env.DATA_DIR=dir;
const {savePoll,getPoll,changePoll,publicPoll,activePolls,votePoll,hashVisitor,pollVisitor,pollState}=await import('../src/lib/polls.mjs');
const {db,one,run}=await import('../src/lib/db.mjs');
const {POST:manage}=await import('../src/pages/api/manage.ts');
const {GET}=await import('../src/pages/api/polls/[id]/index.ts');
const {POST:vote}=await import('../src/pages/api/polls/[id]/vote.ts');
const {pollSidebarData,attachPollSidebar}=await import('../src/lib/poll-sidebar.mjs');
const now=Math.floor(Date.now()/1000),base={question:'En sevdiğin tür?',options:JSON.stringify(['RPG','Strateji']),status:'published',duration_seconds:604800};
const create=(overrides={})=>{const result=savePoll({...base,...overrides},now);assert.ok(result.id,JSON.stringify(result));return result.id;};
const visitor=hashVisitor('visitor');
after(()=>{db.close();rmSync(dir,{recursive:true,force:true});});
test('incomplete drafts remain editable and publication requires valid content',()=>{
 const id=create({question:'',options:'["",""]',status:'draft'});assert.equal(getPoll(id).published_at,null);
 assert.ok(savePoll({...base,id,question:''},now).error);
 assert.ok(savePoll({...base,id,options:'["RPG","rpg"]'},now).error);
 assert.ok(savePoll({...base,id,options:'["RPG",""]'},now).error);
 assert.ok(savePoll({...base,id,options:'null'},now).error);
 assert.ok(savePoll({...base,id,question:'a'.repeat(301)},now).error);
 assert.ok(savePoll({...base,id,options:JSON.stringify(['a'.repeat(151),'b'])},now).error);
 assert.ok(savePoll({...base,id,options:JSON.stringify(Array.from({length:11},(_,i)=>''+i))},now).error);
 assert.ok(savePoll({...base,id,duration_seconds:0},now).error);
 assert.ok(savePoll({...base,id},now).id);assert.equal(getPoll(id).ends_at,now+604800);
});
test('one visitor can vote once per poll; cross-poll options and repeat votes are rejected',()=>{
 const id=create(),other=create(),poll=getPoll(id),foreign=getPoll(other).options[0].id;
 assert.equal(votePoll(id,foreign,visitor,'ip',now).status,400);
 assert.equal(votePoll(id,poll.options[0].id,visitor,'ip',now).ok,true);
 assert.equal(votePoll(id,poll.options[1].id,visitor,'ip',now).status,409);
 assert.equal(getPoll(id).total,1);assert.equal(publicPoll(id,visitor,now).selected,poll.options[0].id);
 assert.equal(publicPoll(id,hashVisitor('other'),now).selected,null);
 assert.equal(votePoll(other,getPoll(other).options[0].id,visitor,'ip',now).ok,true);
});
test('first vote locks question and option order on the server; copy starts without votes',()=>{
 const id=create(),poll=getPoll(id);votePoll(id,poll.options[0].id,visitor,'ip',now);
 assert.equal(savePoll({...base,id,question:'Başka soru',ends_at:now+604800},now).status,409);
 assert.equal(savePoll({...base,id,options:'["Strateji","RPG"]',ends_at:now+604800},now).status,409);
 assert.equal(savePoll({...base,id,ends_at:now+800000},now).id,id);assert.equal(getPoll(id).total,1);
 const copy=changePoll(id,'copy-poll',now);assert.equal(getPoll(copy.id).status,'draft');assert.equal(getPoll(copy.id).total,0);assert.equal(getPoll(copy.id).published_at,null);
});
test('expired, closed, draft, trash and missing polls reject votes; closing needs no cron',()=>{
 const id=create({duration_seconds:60}),option=getPoll(id).options[0].id;
 assert.equal(votePoll(id,option,visitor,'ip',now+60).status,409);assert.equal(pollState(getPoll(id),now+60),'ended');
 assert.equal(activePolls(now+60).some(p=>p.id===id),false);
 const closed=create({unlimited:'1'});assert.equal(getPoll(closed).ends_at,null);assert.equal(changePoll(closed,'close-poll',now).id,closed);
 assert.equal(votePoll(closed,getPoll(closed).options[0].id,visitor,'ip',now).status,409);
 assert.equal(publicPoll(closed,null,now).open,false);
 for(const action of ['trash-poll','restore-poll']){assert.equal(changePoll(closed,action,now).id,closed);assert.equal(publicPoll(closed,null,now),null);}
 assert.equal(votePoll(999999,option,visitor,'ip',now).status,409);
});
test('trash must precede permanent deletion and restored records preserve votes',()=>{
 const id=create(),option=getPoll(id).options[0].id;votePoll(id,option,visitor,'ip',now);
 assert.equal(changePoll(id,'delete-poll',now).status,409);changePoll(id,'trash-poll',now);changePoll(id,'restore-poll',now);
 assert.equal(getPoll(id).status,'draft');assert.equal(getPoll(id).total,1);
 changePoll(id,'trash-poll',now);assert.equal(changePoll(id,'delete-poll',now).id,id);assert.equal(getPoll(id),null);assert.equal(one('SELECT COUNT(*) n FROM poll_votes WHERE poll_id=?',id).n,0);
});
test('stale forms cannot vote for an option whose meaning changed',()=>{
 const id=create(),before=publicPoll(id,null,now);savePoll({...base,id,question:'Yeni soru',ends_at:now+604800},now);
 assert.equal(votePoll(id,getPoll(id).options[0].id,visitor,'ip',now,before.version).status,409);assert.equal(getPoll(id).total,0);
});
test('database uniqueness rejects simultaneous duplicate inserts independently of application checks',()=>{
 const id=create(),option=getPoll(id).options[0].id;
 run('INSERT INTO poll_votes VALUES(?,?,?,?)',id,option,visitor,now);
 assert.throws(()=>run('INSERT INTO poll_votes VALUES(?,?,?,?)',id,option,visitor,now),/UNIQUE/);
 assert.equal(getPoll(id).total,1);
});
test('request rate limit is persisted and window expires',()=>{
 const id=create(),option=getPoll(id).options[0].id;
 run('INSERT OR REPLACE INTO poll_limits VALUES(?,?,?)',hashVisitor('poll-rate:limited-ip'),now,60);
 assert.equal(votePoll(id,option,visitor,'limited-ip',now).status,429);assert.equal(getPoll(id).total,0);
 assert.equal(votePoll(id,option,visitor,'limited-ip',now+61).ok,true);
});
const jar=()=>{const map=new Map();return {get:key=>map.has(key)?{value:map.get(key)}:undefined,set:(key,value,options)=>{map.set(key,value);map.set(key+'-options',options);},map};};
test('visitor cookies are stable, HttpOnly and secure under HTTPS',()=>{
 const cookies=jar(),url=new URL('https://arenaturka.com/');assert.equal(pollVisitor(cookies,url,{create:false}),null);
 const hash=pollVisitor(cookies,url);assert.equal(hash,pollVisitor(cookies,url));assert.notEqual(hash,cookies.map.get('arena_poll_visitor'));
 assert.equal(cookies.map.get('arena_poll_visitor-options').httpOnly,true);assert.equal(cookies.map.get('arena_poll_visitor-options').secure,true);
});
test('public endpoints support anonymous votes and reject wrong origin, invalid payload and absent cookie',async()=>{
 const id=create(),cookies=jar(),url=new URL('https://arenaturka.com/api/polls/'+id);
 const read=await GET({params:{id:String(id)},cookies,url});assert.equal(read.status,200);const {poll}=await read.json();
 assert.match(read.headers.get('cache-control'),/no-store/);
 const submit=(origin=url.origin,body=JSON.stringify({optionId:poll.options[0].id,version:poll.version}),jarValue=cookies)=>vote({params:{id:String(id)},cookies:jarValue,url,clientAddress:'test-ip',request:new Request(url+'/vote',{method:'POST',headers:{origin,'content-type':'application/json'},body})});
 assert.equal((await submit('https://elsewhere.invalid')).status,403);assert.equal((await submit(url.origin,'null')).status,400);
 assert.equal((await submit(url.origin,undefined,jar())).status,400);
 assert.equal((await submit()).status,200);assert.equal((await submit()).status,409);
 assert.equal((await GET({params:{id:'bad'},cookies,url})).status,404);
});
test('concurrent public submissions record exactly one vote',async()=>{
 const id=create(),cookies=jar(),url=new URL('https://arenaturka.com/api/polls/'+id);
 const {poll}=await (await GET({params:{id:String(id)},cookies,url})).json();
 const submit=()=>vote({params:{id:String(id)},cookies,url,clientAddress:'parallel-ip',request:new Request(url+'/vote',{method:'POST',headers:{origin:url.origin,'content-type':'application/json'},body:JSON.stringify({optionId:poll.options[0].id,version:poll.version})})});
 const responses=await Promise.all([submit(),submit()]);assert.deepEqual(responses.map(r=>r.status).sort(),[200,409]);assert.equal(getPoll(id).total,1);
});
async function admin(fields,session={auth_kind:'member',member_id:1,role:'admin',csrf:'test-csrf'}){
 const body=new FormData();for(const [key,value] of Object.entries({csrf:'test-csrf',...fields}))body.set(key,String(value));
 return manage({request:new Request('https://arenaturka.com/api/manage',{method:'POST',body,headers:{accept:'application/json'}}),locals:{admin:session},redirect:(location,status)=>new Response(null,{status,headers:{location}})});
}
test('real admin endpoint requires session and CSRF and provides shared JSON contract',async()=>{
 assert.equal((await admin({action:'save-poll',...base},null)).status,403);assert.equal((await admin({action:'save-poll',...base,csrf:'bad'})).status,403);
 const response=await admin({action:'save-poll',...base}),data=await response.json();assert.equal(data.ok,true,JSON.stringify(data));assert.match(data.location,/^\/admin\/anketler\/\d+/);
 const id=Number(data.location.match(/\/(\d+)/)[1]);assert.equal((await admin({action:'delete-poll',id})).status,400);
 assert.equal((await admin({action:'close-poll',id})).status,200);
 assert.equal((await admin({action:'reopen-poll',id,csrf:'bad'})).status,403);
 assert.equal((await admin({action:'reopen-poll',id})).status,200);
 assert.equal((await admin({action:'reopen-poll',id})).status,409);assert.equal((await admin({action:'copy-poll',id})).status,200);
});
test('sidebar is inserted once above games only when a canonical sidebar and open polls exist',()=>{
 const input='<main><aside class="at-htyw"><section id="games">Oyunlar</section></aside></main>',slot=pollSidebarData(input);assert.ok(slot);
 const output=attachPollSidebar(slot,visitor);assert.equal((output.match(/data-poll-sidebar/g)||[]).length,1);assert.ok(output.indexOf('data-poll-sidebar')<output.indexOf('id="games"'));
 assert.equal(pollSidebarData('<article>Statik sayfa</article>'),null);
 run("UPDATE polls SET status='draft'");assert.equal(pollSidebarData(input),null);
});
test('one open poll hides navigation and script-like content remains escaped',()=>{
 const id=create({question:'</script><img src=x onerror=alert(1)>',options:JSON.stringify(['<b>Bir</b>','İki'])});
 const output=attachPollSidebar(pollSidebarData('<aside class="at-htyw"></aside>'),visitor);
 assert.match(output,/arena-polls-navigation" hidden/);assert.doesNotMatch(output,/<img src=x/);
 assert.match(output,/\\u003c\/script>/);assert.equal(activePolls().length,1);
 changePoll(id,'trash-poll');
});
test('an already ended poll can retain its original end time when metadata is saved',()=>{
 const id=create({duration_seconds:60});
 assert.equal(savePoll({...base,id,duration_seconds:60,ends_at:now+60},now+120).id,id);
 assert.equal(pollState(getPoll(id),now+120),'ended');
});

test('Reopening expired and manually closed polls retains votes and restarts the original duration',()=>{
 for(const mode of ['expired','manual','unlimited']){
  const id=create(mode==='unlimited'?{unlimited:'1'}:{duration_seconds:60});
  const before=getPoll(id),option=before.options[0].id;
  assert.equal(publicPoll(id,null,now).total,0);
  votePoll(id,option,visitor,'reopen-fixture',now);
  assert.equal(getPoll(id).total,1);
  if(mode!=='expired')assert.equal(changePoll(id,'close-poll',now).id,id);
  assert.equal(changePoll(id,'reopen-poll',now+120).id,id);
  const reopened=getPoll(id);
  assert.equal(reopened.ends_at,mode==='unlimited'?null:now+180);
  assert.equal(reopened.closed_at,null);
  assert.equal(reopened.total,1);
  assert.equal(reopened.options[0].id,option);
  assert.equal(votePoll(id,option,visitor,'reopen-fixture',now+121).status,409);
 }
});
