import {db} from './db.mjs';
import {gameSlugs,visibleGameArticles} from './games/profiles.mjs';
import {mediaPreview} from './media-preview.mjs';
import {searchPath} from './urls.mjs';
export const normalizeSearch=value=>String(value||'').toLocaleLowerCase('tr').normalize('NFKD').replace(/[\u0300-\u036f]/g,'').replace(/ı/g,'i').replace(/[^\p{L}\p{N}]+/gu,' ').trim().replace(/\s+/g,' ');
const parse=value=>{try{return JSON.parse(value||'{}');}catch{return {};}};
const matches=(text,words)=>{const tokens=text.split(' ');return words.every((w,i)=>tokens.some(t=>i===words.length-1?t.startsWith(w):t===w));};
const phrase=(text,q)=>(' '+text+' ').includes(' '+q+' ');
export function searchRank(title,text,query){
 const t=normalizeSearch(title),q=normalizeSearch(query),words=q.split(' ');
 if(!q)return 0;
 const hits=words.filter(w=>t.split(' ').some(v=>v.startsWith(w))).length;
 if(phrase(t,q))return 400+hits;
 if(matches(t,words))return 300+hits;
 return matches(t+' '+normalizeSearch(text),words)?100+hits:0;
}
function distance(a,b){
 if(Math.abs(a.length-b.length)>2)return 999;
 const d=Array.from({length:a.length+1},(_,i)=>[i]);for(let j=0;j<=b.length;j++)d[0][j]=j;
 for(let i=1;i<=a.length;i++)for(let j=1;j<=b.length;j++){d[i][j]=Math.min(d[i-1][j]+1,d[i][j-1]+1,d[i-1][j-1]+Number(a[i-1]!==b[j-1]));if(i>1&&j>1&&a[i-1]===b[j-2]&&a[i-2]===b[j-1])d[i][j]=Math.min(d[i][j],d[i-2][j-2]+1);}return d[a.length][b.length];
}
let cachedIndex;
function bucket(map,key,game){
 if(!map.has(key))map.set(key,new Set());
 map.get(key).add(game);
}
function buildIndex(revision,catalog,aliasRows){
 const slugs=gameSlugs(catalog),aliases=new Map();
 for(const a of aliasRows)bucket(aliases,a.game_id,a.name);
 const prefixes=new Map(),lengths=new Map(),owners=new Map();
 for(const g of catalog){
  const profile=parse(g.profile),meta={...parse(g.metadata),...profile.metadata},title=profile.name||g.name;
  const names=[...new Set([title,g.name,...(aliases.get(g.id)||[])].map(normalizeSearch))];
  const year=meta.firstReleaseDate?new Date(meta.firstReleaseDate*1000).getUTCFullYear():null;
  const subtitle=[Number.isFinite(year)?year:null,...(Array.isArray(meta.platforms)?meta.platforms.slice(0,2):[])].filter(Boolean).join(' · ');
  const game={id:g.id,title,names,url:'/oyun/'+slugs.get(g.id),subtitle,cover:profile.cover,coverId:g.cover_id};
  for(const name of names){
   for(const token of name.split(' '))bucket(prefixes,token.slice(0,2),game);
   bucket(lengths,name.length,game);
   owners.set(name,owners.has(name)?null:g.id);
  }
 }
 return {revision,prefixes,lengths,owners};
}
function gameIndex(){
 // Read both tables from one snapshot. Never cache a caller's uncommitted edits.
 const nested=db.isTransaction;
 const revision=db.prepare('SELECT revision FROM game_search_revision WHERE id=1').get().revision;
 if(!nested&&cachedIndex?.revision===revision)return cachedIndex;
 if(!nested)db.exec('BEGIN');
 let catalog,aliases;
 try{
  catalog=db.prepare(`SELECT g.id,g.igdb_id,g.name,g.cover_id,g.metadata,p.value profile FROM games g LEFT JOIN settings p ON p.key='game_profile:'||g.id ORDER BY g.id`).all();
  aliases=db.prepare('SELECT game_id,name FROM game_aliases').all();
 }finally{if(!nested)db.exec('ROLLBACK');}
 const index=buildIndex(revision,catalog,aliases);
 if(!nested)cachedIndex=index;
 return index;
}
function matchingGames(index,q,words){
 // A one-character first token must match exactly in a multi-word query.
 const games=[];
 for(const g of index.prefixes.get(words[0].slice(0,2))||[]){
  const rank=Math.max(...g.names.map(n=>n===q?5:n.startsWith(q)?4:matches(n,words)?3:0));
  if(!rank)continue;
  const thumbnail=g.cover?mediaPreview(g.cover,160):g.coverId?'https://images.igdb.com/igdb/image/upload/t_cover_small/'+g.coverId+'.jpg':null;
  games.push({id:g.id,title:g.title,rank,url:g.url,subtitle:g.subtitle,thumbnail});
 }
 return games.sort((a,b)=>b.rank-a.rank||a.title.localeCompare(b.title,'tr')||a.id-b.id).map(({rank,...g})=>g);
}
const digits=name=>(name.match(/\d+/g)||[]).join();
function suggest(index,q){
 const threshold=q.length<8?1:2,version=digits(q),pool=new Set(),hits=[];
 for(let len=q.length-threshold;len<=q.length+threshold;len++){
  for(const game of index.lengths.get(len)||[])pool.add(game);
 }
 for(const g of pool){
  let d=999;
  for(const name of g.names)if(Math.abs(name.length-q.length)<=threshold&&digits(name)===version)d=Math.min(d,distance(name,q));
  if(d<=threshold)hits.push({id:g.id,title:g.title,d});
 }
 return hits.sort((a,b)=>a.d-b.d||a.id-b.id).slice(0,3).map(g=>({title:g.title,url:searchPath(g.title)}));
}
export function siteSearch(query,{limit=8,offset=0,newest=false}={}){
 const raw=String(query||'').trim().slice(0,150),q=normalizeSearch(raw),words=q.split(' '),allResultsUrl=searchPath(raw);
 if(q.length<2)return {games:[],posts:[],suggestions:[],total:0,allResultsUrl};
 limit=Math.max(1,Math.min(100,Math.floor(limit)||8));offset=Math.max(0,Math.floor(offset)||0);
 const index=gameIndex(),games=matchingGames(index,q,words);
 // Only complete, unambiguous names within the query promote related posts.
 const intents=[],seen=new Set();
 for(let start=0;start<words.length;start++){
  for(let end=start+1;end<=words.length;end++){
   const name=words.slice(start,end).join(' '),id=index.owners.get(name);
   if(id==null||seen.has(name))continue;
   seen.add(name);
   intents.push({id,rest:q.replace(name,' ').trim().split(/\s+/).filter(Boolean)});
  }
 }
 const ftsMatch=terms=>terms.map((w,i)=>'"'+w+'"'+(i===terms.length-1?'*':'')).join(' AND ');
 const related=new Set();
 for(const intent of intents){
  const clause=intent.rest.length?' AND p.id IN (SELECT rowid FROM public_search_fts WHERE public_search_fts MATCH ?)':'';
  const args=intent.rest.length?[intent.id,ftsMatch(intent.rest)]:[intent.id];
  for(const row of db.prepare(`SELECT p.id ${visibleGameArticles} AND pg.game_id=?${clause}`).all(...args))related.add(row.id);
 }
 // FTS selects ALL matches first; only their lightweight titles need scoring.
 db.function('arena_site_search_score',(id,title)=>{
  const score=searchRank(title,'',q);if(score>=300)return score;
  const hits=words.filter(w=>normalizeSearch(title).split(' ').some(v=>v.startsWith(w))).length;
  return (related.has(id)?200:100)+hits;
 });
 const match=ftsMatch(words),candidateIds=[...related];
 const candidateSQL='p.id IN (SELECT rowid FROM public_search_fts WHERE public_search_fts MATCH ?)'+(candidateIds.length?' OR p.id IN ('+candidateIds.map(()=>'?').join(',')+')':'');
 const rows=db.prepare(`WITH ranked AS MATERIALIZED (SELECT p.id,p.title,p.slug,p.cover,p.created_at,c.name category,arena_site_search_score(p.id,p.title) rank FROM posts p JOIN categories c ON c.id=p.category_id WHERE p.status='published' AND (${candidateSQL})), matched AS MATERIALIZED (SELECT * FROM ranked WHERE rank>0) SELECT *,COUNT(*) OVER() total FROM matched ORDER BY ${newest?'':'rank DESC,'}created_at DESC,id DESC LIMIT ? OFFSET ?`).all(match,...candidateIds,limit,offset);
 // Out-of-range pages still need their count, without retaining article bodies.
 const total=rows[0]?.total??(offset?db.prepare(`SELECT COUNT(*) n FROM posts p WHERE p.status='published' AND (${candidateSQL})`).get(match,...candidateIds).n:0);
 const posts=rows.map(p=>({id:p.id,title:p.title,url:'/'+p.slug,thumbnail:mediaPreview(p.cover,160)||null,date:p.created_at,subtitle:p.category}));
 const suggestions=games.length||q.length<4||q.length>120?[]:suggest(index,q);
 return {games,posts,suggestions,total,allResultsUrl};
}
