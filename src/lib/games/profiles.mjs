import {directoryReady,directoryRows,indexedSlugs} from './directory.mjs';
import {slugify} from '../core.mjs';
import {publicProjection} from './projection-cache.mjs';
import {all,cardSelect} from '../db.mjs';
import {normalize} from './detection.mjs';
import {genres as genreLabels,themes as themeLabels,modes as modeLabels,perspectives as perspectiveLabels} from './taxonomy.mjs';
import {readRecord,trKey,priceKey,translationEnabled} from './enrichment.mjs';
// Every catalog game has a public profile. Only eligible articles contribute to its coverage.
// Slugs derive from the name; a colliding name gets its IGDB id appended so URLs stay unique.
export const visibleGameArticles=`FROM post_games pg JOIN posts p ON p.id=pg.post_id JOIN game_match_state s ON s.post_id=p.id JOIN content_versions v ON v.kind='post' AND v.entity_id=p.id WHERE p.status='published' AND s.mode<>'hidden' AND (s.mode='manual' OR (pg.content_version=v.version AND pg.generation=s.generation AND s.status='matched'))`;
const parse=value=>{try{return JSON.parse(value||'{}');}catch{return {};}};
export const profileKey=id=>'game_profile:'+Number(id);
export function readProfileRecord(db,gameId){
 const raw=db.prepare('SELECT value FROM settings WHERE key=?').get(profileKey(gameId))?.value;
 return parse(raw);
}
export function readProfile(db,gameId){
 const value=readProfileRecord(db,gameId);
 const tr=readRecord(db,trKey(gameId)),price=readRecord(db,priceKey(gameId));
 return {
  summary:String(value.summary||''),note:String(value.note||''),hero:String(value.hero||''),storyline:String(value.storyline||''),
  // Auto translation is shown only for the exact source text it was made from; an editor summary always wins.
  translated:tr.done&&translationEnabled(db)?{hash:String(tr.hash||''),summary:String(tr.summary||''),storyline:String(tr.storyline||'')}:null,
  price:Object.hasOwn(value,'price')?value.price:price.at&&(price.free||Number.isSafeInteger(price.final))?{free:!!price.free,final:price.final,initial:price.initial,discount:Number(price.discount||0),at:price.at}:null
 };
}
// Call once per catalog scan, in game ID order, including excluded rows.
export function gameSlugger(){
 const used=new Set();
 return row=>{
  let slug=slugify(row.name)||'oyun';
  while(used.has(slug))slug=slug+'-'+row.igdb_id;
  used.add(slug);
  return slug;
 };
}
export function gameSlugs(rows){
 const next=gameSlugger(),slugs=new Map();
 for(const row of rows)slugs.set(row.id,next(row));
 return slugs;
}
export function gameSlugById(db,id){
 return readSnapshot(db,()=>cardSlugs(db).get(id));
}
export const publicGameSlugs=db=>publicProjection(db,'slugs','all',()=>gameSlugs(db.prepare('SELECT id,igdb_id,name FROM games ORDER BY id').iterate()));
function hydrate(row,profile_record,slug){
   const editorial=parse(profile_record),sourceMetadata=parse(row.metadata);
   return {...row,slug,sourceName:row.name,sourceMetadata,name:editorial.name||row.name,
    cover:editorial.cover||'',metadata:editorial.metadata?{...sourceMetadata,...editorial.metadata}:sourceMetadata};
}
// Coverage changes frequently while matching. Share immutable metadata across
// count updates, and keep the original SQLite ordering for ties.
function identities(db){
 return publicProjection(db,'identity','profiles',()=>{
  const rows=db.prepare(`SELECT g.id,g.igdb_id,g.name,g.url,g.cover_id,g.metadata,profile.value profile_record
    FROM games g LEFT JOIN settings profile ON profile.key='game_profile:'||g.id ORDER BY g.id`).iterate();
  const nextSlug=gameSlugger();
  const map=new Map();
  for(const {profile_record,...row} of rows){
   map.set(row.id,hydrate(row,profile_record,nextSlug(row)));
  }
  return map;
 });
}
const coverage=`WITH coverage AS (SELECT pg.game_id,COUNT(*) n,MAX(p.created_at) latest_at
  ${visibleGameArticles} GROUP BY pg.game_id)`;
const coverageOrder='ORDER BY coalesce(c.n,0) DESC,c.latest_at DESC,g.name,g.id';

// The advisor hero needs three images, not detailed profiles for the whole catalog.
export function advisorCovers(db){
 return publicProjection(db,'catalog','advisor-covers',()=>db.prepare(`${coverage}
   SELECT g.cover_id, coalesce(CASE WHEN json_valid(p.value) THEN json_extract(p.value,'$.cover') END,'') cover
   FROM games g LEFT JOIN coverage c ON c.game_id=g.id
   LEFT JOIN settings p ON p.key='game_profile:'||g.id
   WHERE coalesce(g.cover_id,'')<>'' OR cover<>''
   ${coverageOrder} LIMIT 3`).all());
}
export function publicGames(db){
 if(!db.isTransaction)identities(db);
 return publicProjection(db,'catalog','all',()=>{
  const games=identities(db);
  return db.prepare(`${coverage}
    SELECT g.id,coalesce(c.n,0) count,c.latest_at FROM games g LEFT JOIN coverage c ON c.game_id=g.id
    ${coverageOrder}`).all().map(({id,count,latest_at})=>({...games.get(id),count,latest_at}));
 });
}
// Use the same slug snapshot as the rows, even if another connection commits
// after warming the public index. Never cache an uncommitted reverse index.
const reverseSlugs=new WeakMap();
function byAddress(slugs){
 let ids=reverseSlugs.get(slugs);
 if(!ids){
  ids=new Map();
  for(const [id,slug] of slugs)ids.set(slug,id);
  reverseSlugs.set(slugs,ids);
 }
 return ids;
}

function readSnapshot(db,read){
 if(db.isTransaction)return read();
 if(!directoryReady(db))publicGameSlugs(db);
 db.exec('BEGIN');
 try{
  const result=read();
  db.exec('COMMIT');
  return result;
 }finally{
  if(db.isTransaction)db.exec('ROLLBACK');
 }
}

export const catalogPageSize=48;
export function catalogPage(db,requested){
 const number=Number.isSafeInteger(requested)&&requested>0?requested:1;
 if(!db.isTransaction && !directoryReady(db))publicGameSlugs(db);
 return publicProjection(db,'catalog','page:'+number,()=>{
  const ready=directoryReady(db);
  const total=Number(db.prepare(ready?'SELECT total n FROM game_directory_size WHERE id=1':'SELECT count(*) n FROM games').get().n);
  const page=Math.min(number,Math.max(1,Math.ceil(total/catalogPageSize)));
  const slugs=ready?indexedSlugs(db):publicGameSlugs(db);
  // Resolve editorial overrides only for the selected page. Source names
  // determine the order, including games with no matching articles.
  const rows=ready?directoryRows(db,coverage,total,catalogPageSize,(page-1)*catalogPageSize):db.prepare(`${coverage}, selected AS MATERIALIZED (
    SELECT g.id,g.name,g.cover_id,coalesce(c.n,0) count,c.latest_at
    FROM games g LEFT JOIN coverage c ON c.game_id=g.id
    ${coverageOrder} LIMIT ? OFFSET ?)
    SELECT s.*,p.value profile_record FROM selected s
    LEFT JOIN settings p ON p.key='game_profile:'||s.id
    ORDER BY s.count DESC,s.latest_at DESC,s.name,s.id`).all(catalogPageSize,(page-1)*catalogPageSize);
  const games=rows.map(({profile_record,...row})=>{
   const profile=parse(profile_record);
   return {...row,slug:slugs.get(row.id),name:profile.name||row.name,cover:profile.cover||''};
  });
  return {page,total,games};
 });
}

// Fetch only requested profiles. Keep caller order for similarity rankings.
function selectedProfiles(db,ids,slugs){
 if(!ids.length)return [];
 const rows=db.prepare(`WITH requested AS (SELECT value id FROM json_each(?)),
   coverage AS (SELECT pg.game_id,COUNT(*) n,MAX(p.created_at) latest_at
     ${visibleGameArticles} AND pg.game_id IN (SELECT id FROM requested) GROUP BY pg.game_id)
   SELECT g.id,g.igdb_id,g.name,g.url,g.cover_id,g.metadata,p.value profile_record,
     coalesce(c.n,0) count,c.latest_at FROM games g
   LEFT JOIN settings p ON p.key='game_profile:'||g.id
   LEFT JOIN coverage c ON c.game_id=g.id WHERE g.id IN (SELECT id FROM requested)`).all(JSON.stringify(ids));
 const games=new Map();
 for(const {profile_record,count,latest_at,...row} of rows){
  games.set(row.id,{...hydrate(row,profile_record,slugs.get(row.id)),count,latest_at});
 }
 return ids.flatMap(id=>games.has(id)?[games.get(id)]:[]);
}
const cardSlugs=db=>directoryReady(db)?indexedSlugs(db):publicGameSlugs(db);
export const profilesById=(db,ids)=>readSnapshot(db,()=>selectedProfiles(db,ids,cardSlugs(db)));
export function gameBySlug(db,slug){
 return readSnapshot(db,()=>{
  const ready=directoryReady(db);
  const slugs=ready?indexedSlugs(db):publicGameSlugs(db);
  const id=ready?db.prepare('SELECT game_id FROM game_directory WHERE slug=?').get(slug)?.game_id:byAddress(slugs).get(slug);
  return id===undefined?null:selectedProfiles(db,[id],slugs)[0]??null;
 });
}

// Home-card rows (same select the home page feeds to PostCard) for the game's visible articles.
export function gamePosts(db,gameId,limit=12,offset=0){
 return all(cardSelect+` WHERE p.status='published' AND p.id IN (SELECT p.id ${visibleGameArticles} AND pg.game_id=?) ORDER BY p.created_at DESC,p.id DESC LIMIT ? OFFSET ?`,gameId,limit,offset);
}
const traitLabels={genres:genreLabels,themes:themeLabels,gameModes:modeLabels,perspectives:perspectiveLabels};
const canonicalTraits=Object.fromEntries(Object.entries(traitLabels).map(([key,labels])=>[
 key,new Map(Object.entries(labels).map(([source,label])=>[normalize(source),normalize(label)])),
]));
function traits(metadata,key){
 const labels=canonicalTraits[key];
 const values=new Set((metadata[key]||[]).map(normalize).filter(Boolean).map(value=>labels?.get(value)||value));
 if(key==='themes')values.delete('aksiyon');
 return values;
}
function overlap(left,right){
 const shared=[...left].filter(value=>right.has(value)).length;
 return {shared,similarity:shared?shared/(left.size+right.size-shared):0};
}

// Index only matching traits. Games with identical lists share a normalized
// set. The full profile and current article counts are read for winners only.
const dimensions=['genres','themes','franchises','perspectives','gameModes'];
export function similarityIndex(db){
 return publicProjection(db,'identity','similarity',()=>{
  const index=new Map(),sets=new Map();
  const paths=dimensions.map(key=>"'$."+key+"'").join(',');
  const rows=db.prepare(`SELECT g.id,
    json_extract(CASE WHEN json_valid(g.metadata) THEN g.metadata ELSE '{}' END,${paths}) fields,
    p.value profile_record FROM games g
    LEFT JOIN settings p ON p.key='game_profile:'||g.id`).iterate();
  for(const row of rows){
   const source=JSON.parse(row.fields);
   const edits=parse(row.profile_record).metadata||{};
   const candidate={id:row.id};
   for(const [i,key] of dimensions.entries()){
    const values=Object.hasOwn(edits,key)?edits[key]:source[i];
    const signature=key+':'+JSON.stringify(values||[]);
    if(!sets.has(signature))sets.set(signature,traits({[key]:values},key));
    candidate[key]=sets.get(signature);
    if(i<3)for(const value of candidate[key]){
     const token=key+':'+value;
     if(!index.has(token))index.set(token,[]);
     index.get(token).push(candidate);
    }
   }
  }
  return index;
 });
}
function candidates(index,groups){
 const found=new Set();
 for(const [key,values] of Object.entries(groups))for(const value of values)
  for(const game of index.get(key+':'+value)||[])found.add(game);
 return [...found];
}

// A broad theme such as Action alone adds no evidence. Require corroborating
// themes when both entries have them, or a close genre match with sparse metadata.
export function similarGames(db,game,limit=6){
 const genres=traits(game.metadata,'genres');
 const themes=traits(game.metadata,'themes');
 const franchises=traits(game.metadata,'franchises');
 const perspectives=traits(game.metadata,'perspectives');
 const modes=traits(game.metadata,'gameModes');

 if(!db.isTransaction)similarityIndex(db);
 return readSnapshot(db,()=>{
  const ranked=candidates(similarityIndex(db),{genres,themes,franchises}).filter(other=>other.id!==game.id).flatMap(other=>{
   const series=other.franchises;
   const sameSeries=overlap(franchises,series).shared>0;
   const genre=overlap(genres,other.genres);
   const otherThemes=other.themes;
   const theme=overlap(themes,otherThemes);
   const sparseThemes=!themes.size||!otherThemes.size;
   const similar=theme.shared>=2||(theme.shared>0&&genre.shared>0)||(sparseThemes&&genre.similarity>=0.75);
   if(!sameSeries&&!similar)return [];
   const perspective=overlap(perspectives,other.perspectives).similarity;
   const mode=overlap(modes,other.gameModes).similarity;
   const score=11*Number(sameSeries)+5*theme.similarity+3*genre.similarity+perspective+mode;
   return [{other,score,series}];
  }).sort((a,b)=>b.score-a.score||a.other.id-b.other.id);

  const recommendations=[],seriesCounts=new Map();
  for(const {other,series} of ranked){
   if(recommendations.length>=limit)break;
   // Keep alternatives from one franchise from occupying the entire row.
   if([...series].some(name=>(seriesCounts.get(name)||0)>=2))continue;
   recommendations.push(other);
   for(const name of series)seriesCounts.set(name,(seriesCounts.get(name)||0)+1);
  }
  return selectedProfiles(db,recommendations.map(row=>row.id),cardSlugs(db));
 });
}
