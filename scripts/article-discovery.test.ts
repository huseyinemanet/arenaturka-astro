import test,{after} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
const dir=mkdtempSync(join(tmpdir(),'arena-discovery-'));process.env.DATA_DIR=dir;
const {db,run}=await import('../src/lib/db.mjs');
const {loadArticlePost,loadArticleDiscussion,loadArticleRecommendations}=await import('../src/lib/public-page-data');
after(()=>{db.close();rmSync(dir,{recursive:true,force:true});});
run("INSERT INTO members(id,login,display_name,registered_at) VALUES(1,'fixture','Fixture',1)");
run("INSERT INTO categories(id,name,slug) VALUES(1,'Oyun','oyun'),(2,'Teknoloji','teknoloji')");
for(const [id,category,status,time] of [[1,1,'published',10],[2,2,'published',1],[3,1,'published',2],[4,2,'published',50],[5,1,'draft',99],[6,2,'published',50]] as const){
 run('INSERT INTO posts(id,title,slug,content,category_id,author_id,status,created_at,updated_at) VALUES(?,?,?,?,?,1,?,?,?)',id,'Haber '+id,'fixture-'+id,'<p>Haber</p>',category,status,time,time);
}
run("INSERT INTO tags(id,name,normalized,letter,source_usage_count,created_at) VALUES(1,'ESO','eso','E',0,1)");
run('INSERT INTO post_tags(post_id,tag_id) VALUES(1,1),(2,1),(5,1)');
test('Shared tags precede category; latest fallback fills remaining places and excludes drafts/current post',()=>{
 const result=loadArticleDiscussion(loadArticlePost('fixture-1')!,1);
 assert.deepEqual(result.related.slice(0,2).map(p=>p.id),[2,3]);
 assert.ok([4,6].includes(result.related[2].id));
 assert.deepEqual(result.related.map(p=>p.recommendation_reason),['Ortak etiket','Aynı kategori','Son haberler','Son haberler']);
});
test('Talking ranks approved recent comments only and keeps the real empty state',()=>{
 const post=loadArticlePost('fixture-1')!;
 assert.equal(loadArticleDiscussion(post,1).talking.length,0);
 const now=Math.floor(Date.now()/1000);
 for(const [postId,status,time] of [[2,'approved',now],[3,'approved',now-31*86400],[4,'pending',now],[5,'approved',now],[1,'approved',now]] as const)
 run('INSERT INTO guest_comments(post_id,author_name,content,status,created_at,request_hash) VALUES(?,?,?,?,?,?)',postId,'Fixture','Yorum',status,time,'fixture-'+postId);
 assert.deepEqual(loadArticleDiscussion(post,1).talking.map(p=>[p.id,p.recent_comments]),[[2,1]]);
});

test('Discovery SSR exposes reasons, accessible dismiss button, real discussion counts and escaped headlines',async()=>{
 const {astroRenderer}=await import('./helpers/render-astro.mjs');
 const renderer=await astroRenderer();
 try{
  const {related,talking}=loadArticleDiscussion(loadArticlePost('fixture-1')!,1);
  const html=await renderer.render('src/components/native/ArticleDiscovery.astro',{mode:'related',posts:related});
  const escaped=await renderer.render('src/components/native/ArticleDiscovery.astro',{mode:'related',posts:[{...related[0],title:'<script>unsafe</script>'}]});
  assert.doesNotMatch(escaped,/<script>unsafe/);assert.match(escaped,/&lt;script&gt;unsafe/);
  assert.match(html,/Okumaya devam et/);assert.match(html,/Ortak etiket/);assert.match(html,/Aynı kategori/);assert.match(html,/Son haberler/);
  const next=await renderer.render('src/components/native/ArticleDiscovery.astro',{mode:'next',posts:related.slice(0,1)});
  assert.match(next,/data-article-next[^>]*hidden/);assert.match(next,/aria-label="Sonraki haber kartını kapat"/);assert.match(next,/fixture-2/);assert.match(next,/data-nucleo="close"/);assert.doesNotMatch(next,/Haberi oku/);
  const discussion=await renderer.render('src/components/native/ArticleDiscovery.astro',{mode:'talking',posts:talking});
  assert.match(discussion,/Şu an konuşulanlar/);assert.match(discussion,/1 yeni yorum/);assert.match(discussion,/<img[^>]+width="64"/);assert.doesNotMatch(discussion,/talking-rank/);
 }finally{await renderer.close();}
});

test('Next article follows publication chronology, breaks equal-time ties by ID and ends without wrapping',()=>{
 assert.equal(loadArticleDiscussion(loadArticlePost('fixture-6')!,1).next?.id,4);
 assert.equal(loadArticleDiscussion(loadArticlePost('fixture-4')!,1).next?.id,1);
 assert.equal(loadArticleDiscussion(loadArticlePost('fixture-1')!,1).next?.id,3);
 assert.equal(loadArticleDiscussion(loadArticlePost('fixture-2')!,1).next,undefined);
});

test('Per-render shuffle varies the cards within relevance tiers, keeps unique published candidates and bounds the recent pool',()=>{
 const post=loadArticlePost('fixture-1')!;
 for(let id=10;id<=45;id++)run("INSERT INTO posts(id,title,slug,content,category_id,author_id,status,created_at,updated_at) VALUES(?,?,?,'<p>Haber</p>',1,1,'published',?,?)",id,'Haber '+id,'fixture-'+id,id,id);
 const first=loadArticleRecommendations(post,()=>.5),second=loadArticleRecommendations(post,()=>.999);
 assert.notDeepEqual(first.map(p=>p.id),second.map(p=>p.id));
 for(const cards of [first,second]){
  assert.equal(cards.length,9);assert.equal(new Set(cards.map(p=>p.id)).size,9);
  assert.equal(cards[0].id,2);assert.equal(cards[0].recommendation_reason,'Ortak etiket');
  for(const card of cards.slice(1)){assert.equal(card.category_id,1);assert.ok(card.id>=17);assert.equal(card.status,'published');}
  assert.ok(cards.every(p=>p.id!==1&&p.id!==5));
 }
});

test('Reading settings bound recommendation count, hide the section and configure its rendered carousel',async()=>{
 const {saveSettings}=await import('../src/lib/site-settings.mjs');
 const {astroRenderer}=await import('./helpers/render-astro.mjs');
 const renderer=await astroRenderer();
 try{
  saveSettings({related_count:'18',related_title:'Benzer <haberler>',related_columns:'4',related_step:'1',related_loop:'1',related_speed:'15',related_arrows:'0',related_dots:'0'});
  const post=loadArticlePost('fixture-1')!,posts=loadArticleRecommendations(post);
  assert.equal(posts.length,18);assert.equal(new Set(posts.map(p=>p.id)).size,18);assert.ok(posts.every(p=>p.status==='published'&&p.id!==post.id));
  const html=await renderer.render('src/components/native/ArticleDiscovery.astro',{mode:'related',posts});
  assert.match(html,/Benzer &lt;haberler&gt;/);assert.match(html,/--related-columns:4/);assert.doesNotMatch(html,/class="[^"]*article-carousel-arrow/);assert.doesNotMatch(html,/class="article-carousel-dots"/);
  saveSettings({related_enabled:'0'});assert.deepEqual(loadArticleRecommendations(post),[]);
  const hidden=await renderer.render('src/components/native/ArticleDiscovery.astro',{mode:'related',posts});assert.doesNotMatch(hidden,/class="article-recommendations"/);
 }finally{
  saveSettings({related_enabled:'1',related_count:'9',related_title:'Okumaya devam et',related_columns:'3',related_step:'auto',related_loop:'0',related_speed:'25',related_arrows:'1',related_dots:'1'});
  await renderer.close();
 }
});

test('multiple matching tags outrank category and unrelated recent posts',()=>{
 db.exec('BEGIN');
 try{
  run("INSERT INTO tags(id,name,normalized,letter,source_usage_count,created_at) VALUES(2,'New','new','N',0,1)");
  run('INSERT INTO post_tags(post_id,tag_id) VALUES(1,2),(2,2),(3,2),(5,2)');
  const cards=loadArticleRecommendations(loadArticlePost('fixture-1')!,()=>0);
  assert.deepEqual(cards.slice(0,2).map(p=>[p.id,p.recommendation_reason]),[[2,'Ortak etiket'],[3,'Ortak etiket']]);
  assert.ok(!cards.some(p=>p.id===1||p.id===5));
 }finally{db.exec('ROLLBACK');}
});
