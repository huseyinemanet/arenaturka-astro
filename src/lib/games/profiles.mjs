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
 return publicGameSlugs(db).get(id);
}
export const publicGameSlugs=db=>publicProjection(db,'slugs','all',()=>gameSlugs(db.prepare('SELECT id,igdb_id,name FROM games ORDER BY id').all()));
// Coverage changes frequently while matching. Share immutable metadata across
// count updates, and keep the original SQLite ordering for ties.
function identities(db){
 return publicProjection(db,'identity','profiles',()=>{
  const rows=db.prepare(`SELECT g.id,g.igdb_id,g.name,g.url,g.cover_id,g.metadata,profile.value profile_record
    FROM games g LEFT JOIN settings profile ON profile.key='game_profile:'||g.id ORDER BY g.id`).iterate();
  const nextSlug=gameSlugger();
  const map=new Map();
  for(const {profile_record,...row} of rows){
   const editorial=parse(profile_record),sourceMetadata=parse(row.metadata);
   map.set(row.id,{...row,slug:nextSlug(row),sourceName:row.name,sourceMetadata,name:editorial.name||row.name,
    cover:editorial.cover||'',metadata:editorial.metadata?{...sourceMetadata,...editorial.metadata}:sourceMetadata});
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
export const gameBySlug=(db,slug)=>publicGames(db).find(game=>game.slug===slug)||null;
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

// Every eligible pair shares a series, theme or genre. Keep only postings,
// not per-game sets or a quadratic similarity matrix.
const similarityIndexes=new WeakMap();
function candidates(games,groups){
 let index=similarityIndexes.get(games);
 if(!index){
  index=new Map();
  for(const game of games)for(const key of Object.keys(groups))for(const value of traits(game.metadata,key)){
   const token=key+':'+value;
   if(!index.has(token))index.set(token,[]);
   index.get(token).push(game);
  }
  similarityIndexes.set(games,index);
 }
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

 const ranked=candidates(publicGames(db),{genres,themes,franchises}).filter(other=>other.id!==game.id).flatMap(other=>{
  const metadata=other.metadata;
  const series=traits(metadata,'franchises');
  const sameSeries=overlap(franchises,series).shared>0;
  const genre=overlap(genres,traits(metadata,'genres'));
  const otherThemes=traits(metadata,'themes');
  const theme=overlap(themes,otherThemes);
  const sparseThemes=!themes.size||!otherThemes.size;
  const similar=theme.shared>=2||(theme.shared>0&&genre.shared>0)||(sparseThemes&&genre.similarity>=0.75);
  if(!sameSeries&&!similar)return [];
  const perspective=overlap(perspectives,traits(metadata,'perspectives')).similarity;
  const mode=overlap(modes,traits(metadata,'gameModes')).similarity;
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
 return recommendations;
}
