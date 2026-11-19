import {slugify} from '../core.mjs';
import {all,cardSelect} from '../db.mjs';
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
function gameSlugs(rows){
 const used=new Set(),slugs=new Map();
 for(const row of rows){
  let slug=slugify(row.name)||'oyun';
  while(used.has(slug))slug=slug+'-'+row.igdb_id;
  used.add(slug);
  slugs.set(row.id,slug);
 }
 return slugs;
}
export function gameSlugById(db,id){
 return gameSlugs(db.prepare('SELECT id,igdb_id,name FROM games WHERE id<=? ORDER BY id').all(id)).get(id);
}
export function publicGames(db){
 const rows=db.prepare(`SELECT g.id,g.igdb_id,g.name,g.url,g.cover_id,g.metadata, profile.value profile_record,
  (SELECT COUNT(*) ${visibleGameArticles} AND pg.game_id=g.id) count,
  (SELECT MAX(p.created_at) ${visibleGameArticles} AND pg.game_id=g.id) latest_at
  FROM games g LEFT JOIN settings profile ON profile.key='game_profile:'||g.id ORDER BY count DESC,latest_at DESC,g.name,g.id`).all();
 const slugs=gameSlugs([...rows].sort((a,b)=>a.id-b.id));
 return rows.map(({profile_record,...row})=>{
  const editorial=parse(profile_record);
  const sourceMetadata=parse(row.metadata);
  return {...row,slug:slugs.get(row.id),sourceName:row.name,sourceMetadata,name:editorial.name||row.name,cover:editorial.cover||'',metadata:{...sourceMetadata,...editorial.metadata}};
 });
}
export const gameBySlug=(db,slug)=>publicGames(db).find(game=>game.slug===slug)||null;
// Home-card rows (same select the home page feeds to PostCard) for the game's visible articles.
export function gamePosts(db,gameId,limit=12,offset=0){
 return all(cardSelect+` WHERE p.status='published' AND p.id IN (SELECT p.id ${visibleGameArticles} AND pg.game_id=?) ORDER BY p.created_at DESC,p.id DESC LIMIT ? OFFSET ?`,gameId,limit,offset);
}
// Games sharing a genre with the current one, most covered first.
export function similarGames(db,game,limit=6){
 const genres=new Set(game.metadata.genres||[]);
 if(!genres.size)return [];
 return publicGames(db).filter(other=>other.id!==game.id&&(other.metadata.genres||[]).some(g=>genres.has(g))).slice(0,limit);
}
