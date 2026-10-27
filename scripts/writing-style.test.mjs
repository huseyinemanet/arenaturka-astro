import {test} from 'node:test';
import assert from 'node:assert/strict';
import {writingText,writingMarkup,writingResponse} from '../src/lib/writing-style.mjs';
test('house style covers composed and combining circumflex but retains Turkish letters',()=>{
 assert.equal(writingMarkup('<p title=ĉ>ĝ</p>'),'<p title="c">g</p>');
 assert.equal(writingText('âîûÂÎÛ êôŵŷ a\u0302 çğıöşü ÇĞİÖŞÜ'),'aiuAIU eowy a çğıöşü ÇĞİÖŞÜ');
});
test('markup changes displayed text and entities without changing URLs or executable code',()=>{
 const html='<p title="Hâlâ">k&acirc;r &#238; a&#770; <a href="/hâlâ">hâlâ</a></p><script>const x="â"</script><style>.â{}</style><img src="/â.jpg" alt="Hikâye">';
 assert.equal(writingMarkup(html),'<p title="Hala">kar i a <a href="/hâlâ">hala</a></p><script>const x="â"</script><style>.â{}</style><img src="/â.jpg" alt="Hikaye">');
});
test('response retains cookies and status; binary responses remain untouched',async()=>{
 const response=await writingResponse(new Response('<h1>Hâlâ</h1>',{headers:{'content-type':'text/html','set-cookie':'x=y','etag':'old'}}));
 assert.equal(await response.text(),'<h1>Hala</h1>');assert.equal(response.headers.get('set-cookie'),'x=y');assert.equal(response.headers.has('etag'),false);
 const binary=new Response('â',{headers:{'content-type':'application/octet-stream'}});assert.equal(await writingResponse(binary),binary);
});

test('stored cleanup previews, preserves routes/status/dates and is idempotent',async()=>{
 const {DatabaseSync}=await import('node:sqlite');const {normalizeStoredWriting}=await import('./normalize-writing-style.mjs');
 const db=new DatabaseSync(':memory:');
 try{
  db.exec("CREATE TABLE posts(id INTEGER PRIMARY KEY,title TEXT,content TEXT,excerpt TEXT,search_text TEXT,slug TEXT,status TEXT,updated_at INTEGER); INSERT INTO posts VALUES(1,'Hâlâ','<a href=\"/â\">kâr</a>','Millî','hâlâ','hâlâ','published',123)");
  assert.equal(normalizeStoredWriting(db).changes.length,4);
  assert.equal(db.prepare('SELECT title FROM posts').get().title,'Hâlâ');
  const result=normalizeStoredWriting(db,{apply:true,includeOriginals:true});assert.equal(result.originals.length,4);
  const row=db.prepare('SELECT * FROM posts').get();assert.equal(row.title,'Hala');assert.equal(row.content,'<a href="/â">kar</a>');assert.equal(row.slug,'hâlâ');assert.equal(row.status,'published');assert.equal(row.updated_at,123);
  assert.deepEqual(normalizeStoredWriting(db).changes,[]);
 }finally{db.close();}
});
