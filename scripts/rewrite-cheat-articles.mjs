import {readFileSync} from 'node:fs';
import {cleanHtml,plain,searchable} from '../src/lib/core.mjs';
import {contentVersion,withContentWrite} from '../src/lib/content-history.mjs';
import {one,run,db} from '../src/lib/db.mjs';

const apply=process.argv.includes('--apply');
const input=process.argv.find(value=>value.endsWith('.json'));
if(!input)throw new Error('Kullanim: node scripts/rewrite-cheat-articles.mjs DOSYA.json [--apply]');
const payload=JSON.parse(readFileSync(input,'utf8'));
if(!Array.isArray(payload?.articles)||!payload.articles.length)throw new Error('articles bos olamaz');

const seen=new Set();
const prepared=payload.articles.map(article=>{
 const id=Number(article.id),version=Number(article.version);
 if(!Number.isSafeInteger(id)||id<1||seen.has(id))throw new Error('Gecersiz veya yinelenen id: '+article.id);
 seen.add(id);
 if(!Number.isSafeInteger(version)||version<1)throw new Error('Gecersiz surum: '+id);
 const current=one(`SELECT p.*,c.name category FROM posts p JOIN categories c ON c.id=p.category_id WHERE p.id=?`,id);
 if(!current||current.category!=='Oyun Hileleri'||current.status!=='published')throw new Error('Yayinda Oyun Hileleri kaydi degil: '+id);
 if(current.title!==article.title||current.slug!==article.slug)throw new Error('Baslik veya adres degisti: '+id);
 if(contentVersion('post',id)!==version)throw new Error('Surum cakismasi: '+id);
 const content=cleanHtml(String(article.content||'')),excerpt=String(article.excerpt||'').trim();
 if(plain(content).length<700||excerpt.length<80||excerpt.length>500)throw new Error('Icerik veya ozet siniri: '+id);
 if(!Array.isArray(article.sources)||!article.sources.length||article.sources.some(url=>!/^https:\/\//.test(url)))throw new Error('Dogrulama kaynagi eksik: '+id);
 return {article,current,content,excerpt};
});

if(!apply){
 console.log(JSON.stringify({mode:'preview',count:prepared.length,articles:prepared.map(({article,current,content})=>({id:article.id,title:article.title,version:article.version,oldLength:plain(current.content).length,newLength:plain(content).length,sources:article.sources.length}))},null,2));
 db.close();process.exit(0);
}

const now=Math.floor(Date.now()/1000),results=[];
for(const {article,current,content,excerpt} of prepared){
 const result=withContentWrite('post',article.id,article.version,'codex-editorial','verified-cheat-rewrite',()=>{
  run('UPDATE posts SET content=?,excerpt=?,search_text=?,updated_at=? WHERE id=?',content,excerpt,searchable(current.title+' '+plain(content)),now,article.id);
  return {};
 });
 if(result.error)throw new Error(`${article.id}: ${result.error}`);
 results.push({id:article.id,version:result.version});
}
console.log(JSON.stringify({mode:'applied',count:results.length,results}));
db.close();
