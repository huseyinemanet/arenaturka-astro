import test,{after} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,readFileSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {parseDocument} from 'htmlparser2';
import {findAll,findOne} from 'domutils';
import {astroRenderer} from './helpers/render-astro.mjs';
const directory=mkdtempSync(join(tmpdir(),'arena-producers-'));process.env.DATA_DIR=directory;
const {enhanceControls}=await import('../src/lib/ui-controls');
const {producerAttributes}=await import('../src/lib/producer-attributes');
const {adminField}=await import('../src/lib/admin-fields');
const {savePoll,activePolls,publicPoll,sharedPoll,hashVisitor,votePoll,getPoll}=await import('../src/lib/polls.mjs');
const {pollSidebarData,attachPollSidebar}=await import('../src/lib/poll-sidebar.mjs');
const {db}=await import('../src/lib/db.mjs');
const renderer=await astroRenderer();
after(async()=>{await renderer.close();db.close();rmSync(directory,{recursive:true,force:true});});
const tree=(node:any):any=>node.type==='text'?node.data.trim()?['text',node.data]:null:node.type==='comment'&&!node.data.trim()?null:[node.name||node.type,Object.fromEntries(Object.entries(node.attribs||{}).sort(([a],[b])=>a.localeCompare(b))),(node.children||[]).map(tree).filter(Boolean)];
const normalize=(html:string)=>tree(parseDocument(html));
const element=(html:string,tag:string)=>findOne(n=>n.name===tag,parseDocument(html).children,true)!;
const serialize=(attrs:Record<string,unknown>)=>Object.entries(attrs).filter(([,v])=>v!==false&&v!==undefined&&v!==null).map(([k,v])=>k+'="'+String(v===true?'':v).replace(/&/g,'&amp;').replace(/"/g,'&quot;').replace(/</g,'&lt;')+'"').join(' ');

test('Native producers match the frozen control adapter across variants, constraints and parent contexts',async()=>{
 const fixtures:[string,Record<string,unknown>,string,string,boolean?][]=[
 ...['text','email','password','search','number','date','file','color','checkbox','radio','hidden'].map(type=>['input',{type,name:'field',value:'İzmir & İstanbul',required:true,disabled:true},'',''] as [string,Record<string,unknown>,string,string]),
 ['input',{name:'implicit',minlength:2,maxlength:60},'',''],['input',{hidden:true,name:'hidden-native'},'',''],
 ['input',{type:'search',placeholder:'Ara'},'','search-field'],
 ['textarea',{name:'comment',rows:5,maxlength:5000,required:true},'Türkçe &amp; içerik',''],
 ['select',{name:'choice',required:true},'<option value="a">A</option><option selected value="b">B</option>',''],
 ['button',{type:'submit',name:'status',value:'draft',class:'button secondary small-button'},'Kaydet',''],
 ['button',{type:'button','data-location-request':'',style:'color:red'},'Konum',''],
 ['button',{type:'submit','aria-label':'Ara'},'Ara','inline-search dark'],
 ...['default','outline','ghost','destructive','secondary','link','loadMore'].map(variant=>['button',{'data-ui-variant':variant},'A',''] as [string,Record<string,unknown>,string,string]),
 ['a',{class:'page-numbers pagination-direction next',href:'/haberler/sayfa/2'},'Sonraki',''],
 ['a',{class:'button secondary','data-ui-class':'text-foreground',href:'/'},'Dön',''],
 ['a',{href:'/gizlilik'},'Politika',''],['label',{},'Ad',''],['label',{},'<input type="checkbox" checked/>Onay','',true],
 ];
 for(const management of [false,true])for(const [tag,attributes,children,parentClass,choiceLabel]of fixtures){
  // Predeclared field metadata is independent of the shared appearance contract.
  const attrs=management&&['input','textarea','select'].includes(tag)&&attributes.type!=='hidden'?{...attributes,id:'fixed','data-admin-field':''}:attributes;
  const content=management&&choiceLabel?children.replace('<input ','<input id="fixed" data-admin-field="" '):children;
  const raw='<'+tag+' '+serialize(attrs)+'>'+content+(['input','img'].includes(tag)?'':'</'+tag+'>');
  const wrap=(content:string)=>'<body class="arena-native-site'+(management?' arena-management':'')+'"><div class="'+(management?'admin-surface':'public')+'"><div class="'+parentClass+'">'+content+'</div></div></body>';
  const actual=await renderer.render('src/components/controls/Control.astro',{tag,...attrs,parentClass,choiceLabel,management},{default:content});
  assert.deepEqual(normalize(wrap(actual)),normalize(enhanceControls(wrap(raw))),tag+' '+JSON.stringify(attrs)+' '+parentClass);
 }
});

test('Image loading, internal URL aliases and active navigation are supplied at producers',()=>{
 for(const src of ['/media/example.jpg','/tema/avatars/a.png','https://example.test/a.webp','/logo.svg?x=1','data:image/png;base64,abc','/tema/assets/a.png',''])for(const marker of [undefined,'']){
  const attributes={src,...(marker!==undefined?{'data-no-skeleton':marker}:{})};
  assert.deepEqual(producerAttributes('img',attributes),element(enhanceControls('<img '+serialize(attributes)+'>'),'img').attribs);
 }
 for(const href of ['/yazi/haber#yorumlar','/bilgi/gizlilik','https://arenaturka.com/yazi/haber?q=1','https://example.test/yazi/a'])assert.equal(producerAttributes('a',{href}).href,element(enhanceControls('<a href="'+href+'">A</a>'),'a').attribs.href);
 assert.equal(producerAttributes('a',{'data-nav':'home',href:'/'},{publicPath:'/'} )['aria-current'],'page');
 assert.equal(producerAttributes('a',{'data-nav':'home',href:'/'},{publicPath:'/haberler'})['aria-current'],undefined);
 assert.equal(producerAttributes('a',{'data-nav':'platform-pc'},{publicPath:'/platform/pc'})['aria-current'],'page');
});

function remapGeneratedIds(before:string,after:string){
 const a=parseDocument(before),b=parseDocument(after),left=findAll(n=>!!n.attribs?.id,a.children),right=findAll(n=>!!n.attribs?.id,b.children);
 assert.equal(left.length,right.length);assert.equal(new Set(right.map(n=>n.attribs.id)).size,right.length);
 const map=new Map<string,string>();for(let i=0;i<left.length;i++)if(left[i].attribs.id!==right[i].attribs.id){assert.match(left[i].attribs.id,/^admin-field-\d+$/);map.set(right[i].attribs.id,left[i].attribs.id);}
 for(const n of findAll(()=>true,b.children))for(const key of ['id','for','aria-labelledby','aria-describedby'])if(n.attribs[key])n.attribs[key]=n.attribs[key].split(' ').map(value=>map.get(value)||value).join(' ');
 return [tree(a),tree(b)];
}
test('Explicit admin field producers preserve labels, help, required markers and successful form values',async()=>{
 for(const group of [null,{name:'Örnek',kind:'automatic',min_comments:5,color:'#64748b',description:'Türkçe açıklama'},{name:'Özel',kind:'manual',min_comments:0,color:'#123456',description:''}]){
  const expected=await renderer.render('scripts/fixtures/stage5/MemberGroupFields.astro',{group});
  const actual=await renderer.render('src/components/MemberGroupFields.astro',{group},{},{locals:{}});
  const wrap=(content:string)=>'<body class="arena-management"><div class="admin-surface"><form>'+content+'</form></div></body>';
  const [a,b]=remapGeneratedIds(enhanceControls(wrap(expected)),wrap(actual));assert.deepEqual(b,a);
 }
 const one={},two={};assert.equal(adminField(one).id,'arena-admin-field-1');assert.equal(adminField(one).id,'arena-admin-field-2');assert.equal(adminField(two).id,'arena-admin-field-1','request isolation');
});

test('Native poll sidebar preserves public JSON, navigation and no-JavaScript content without private votes',async()=>{
 const visitor=hashVisitor('fixture'),now=Math.floor(Date.now()/1000);
 for(const count of [0,1,2]){
  if(count)savePoll({question:'Soru </script> & İzmir '+count,options:'["Bir","İki"]',status:'published',duration_seconds:604800},now);
  const active=activePolls(),html='<aside class="at-1llg1bl"></aside>',slot=pollSidebarData(html,active);
  const data=active.map(p=>sharedPoll(p.id));
  const actual=await renderer.render('src/components/native/PollSidebar.astro',{},{},{locals:{publicPolls:data}});
  assert.deepEqual(normalize('<aside class="at-1llg1bl">'+actual+'</aside>'),normalize(enhanceControls(slot?attachPollSidebar(slot):html)));
  if(count){assert(!actual.includes('</script> &'));assert.deepEqual(JSON.parse(element(actual,'script').children.map((n:any)=>n.data).join('')),data);}
 }
 const poll=getPoll(activePolls()[0].id);votePoll(poll.id,poll.options[0].id,visitor,'fixture',now);
 const data=[sharedPoll(poll.id)],actual=await renderer.render('src/components/native/PollSidebar.astro',{},{},{locals:{publicPolls:data}});
 assert.equal(JSON.parse(element(actual,'script').children.map((n:any)=>n.data).join(''))[0].selected,null);assert.equal(data[0].version,'');assert.equal(publicPoll(poll.id,visitor).selected,poll.options[0].id);
});

test('Request middleware and native layouts do not buffer or parse HTML responses',()=>{
 const middleware=readFileSync('src/middleware.ts','utf8');
 assert.doesNotMatch(middleware,/enhanceControls|response\.text\(|response\.arrayBuffer\(|response\.clone\(/);
 for(const file of ['Site','BaseLayout','Management'])assert.doesNotMatch(readFileSync('src/layouts/'+file+'.astro','utf8'),/slots\.render|enhanceControls|attachPollSidebar|pollSidebarData|annotateAdminFields/);
 assert.match(readFileSync('astro.config.mjs','utf8'),/experimentalDisableStreaming:\s*true/,'Preserve complete private/logged error responses before sending headers');
});

test('Explicit video capabilities agree with the previous serialized fragment checks',async()=>{
 const {videoInContent}=await import('../src/lib/page-capabilities');
 for(const html of ['<figure class="arena-video"></figure>',"<figure class='arena-video'></figure>",'<figure class=arena-video></figure>','<figure class="&#97;rena-video"></figure>','<figure class="arena-video extra"></figure>','<p>İçerik</p>']){
  const {getOuterHTML}=await import('domutils');
  const serialized=parseDocument(html).children.map(n=>getOuterHTML(n,{encodeEntities:'utf8'})).join('');
  assert.equal(videoInContent(html),serialized.includes('class="arena-video"'),html);
 }
});
