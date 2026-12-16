import {normalize,ruleDetector,validateDetection} from './detection.mjs';
export const IGDB_FIELDS='id,name,url,alternative_names.name,cover.image_id,first_release_date,game_modes.name,multiplayer_modes.platform.name,multiplayer_modes.onlinemax,multiplayer_modes.onlinecoopmax,multiplayer_modes.offlinecoopmax,themes.name,language_supports.language.locale,language_supports.language_support_type.name,websites.url,rating,rating_count,aggregated_rating,aggregated_rating_count,genres.name,platforms.abbreviation,platforms.name,involved_companies.developer,involved_companies.publisher,involved_companies.company.name,age_ratings.organization.name,age_ratings.rating_category.rating,game_type.type,parent_game.id,parent_game.name,parent_game.alternative_names.name,remakes.id,remakes.name,remasters.id,remasters.name,expansions.id,expansions.name,dlcs.id,dlcs.name,version_parent.id,version_parent.name,summary,storyline,artworks.image_id,artworks.width,artworks.height,screenshots.image_id,videos.video_id,videos.name,release_dates.date,release_dates.platform.name,release_dates.release_region.region,release_dates.status.name,game_engines.name,franchises.name,player_perspectives.name';
const clip=(value,max)=>typeof value==='string'?value.trim().slice(0,max):'';
const names=list=>[...new Set((list||[]).map(x=>clip(x?.name,120)).filter(Boolean))].slice(0,12);
const positiveInteger=value=>Number.isSafeInteger(value)&&value>0?value:0;
export function decodeTimeToBeat(rows,id){
 if(!Array.isArray(rows))throw new Error('invalid-provider-data');
 const row=rows.find(row=>row?.game_id===id);
 const count=positiveInteger(row?.count);
 const main=positiveInteger(row?.hastily),extras=positiveInteger(row?.normally),complete=positiveInteger(row?.completely);
 return count&&(main||extras||complete)?{main,extras,complete,count}:null;
}
function multiplayerLimits(row){
 return (row.multiplayer_modes||[]).flatMap(mode=>{
  const platform=clip(mode.platform?.name,60);
  const online=positiveInteger(mode.onlinemax),onlineCoop=positiveInteger(mode.onlinecoopmax),localCoop=positiveInteger(mode.offlinecoopmax);
  return platform&&(online>1||onlineCoop>1||localCoop>1)?[{platform,online,onlineCoop,localCoop}]:[];
 }).slice(0,20);
}
// Provider media is untrusted: only well-formed ids reach URLs built at render time.
function profileMedia(row){
 const artwork=(row.artworks||[]).filter(image=>/^[a-zA-Z0-9_]{3,40}$/.test(image?.image_id||'')&&image.image_id!==row.cover?.image_id&&image.width>0&&image.height>0);
 return {
  summary:clip(row.summary,4000),storyline:clip(row.storyline,6000),
  artworks:artwork.filter(image=>image.width>image.height).map(image=>image.image_id).slice(0,12),
  galleryArtworks:artwork.filter(image=>image.width<=image.height).map(image=>image.image_id).slice(0,12),
  screenshots:(row.screenshots||[]).map(x=>x?.image_id).filter(id=>/^[a-zA-Z0-9_]{3,40}$/.test(id||'')).slice(0,12),
  videos:(row.videos||[]).filter(x=>/^[A-Za-z0-9_-]{11}$/.test(x?.video_id||'')).map(x=>({id:x.video_id,name:clip(x.name,120)})).slice(0,4),
  releaseDates:(row.release_dates||[]).filter(x=>Number.isFinite(x?.date)).map(x=>({date:x.date,platform:clip(x.platform?.name,60),region:clip(x.release_region?.region,40),status:clip(x.status?.name,40)})).sort((a,b)=>a.date-b.date).slice(0,30),
  engines:names(row.game_engines),franchises:names(row.franchises),perspectives:names(row.player_perspectives)
 };
}
function score(value,count,allowUncounted=false){return Number.isFinite(value)&&value>=0&&value<=100&&Number.isSafeInteger(count)&&(count>0||(allowUncounted&&count===0&&value>0))?{value:Math.round(value),count}:null;}
export const decodeGameScores=row=>({
 userScore:score(row.rating,row.rating_count),
 criticScore:score(row.aggregated_rating,row.aggregated_rating_count,true),
});
export function decodeGame(row){
 if(!Number.isSafeInteger(row?.id)||!row.name||!/^https:\/\/(www\.)?igdb\.com\/games\//.test(row.url||''))throw new Error('invalid-provider-data');
 const parentAliases=[row.parent_game?.name,...(row.parent_game?.alternative_names||[]).map(a=>a.name)].filter(Boolean);
 return {id:row.id,name:row.name,url:row.url,aliases:(row.alternative_names||[]).map(a=>a.name).filter(a=>a&&!parentAliases.some(p=>normalize(p)===normalize(a))),coverId:/^[a-zA-Z0-9_]+$/.test(row.cover?.image_id||'')?row.cover.image_id:'',metadata:{firstReleaseDate:Number.isFinite(row.first_release_date)?row.first_release_date:null,gameModes:(row.game_modes||[]).map(x=>x.name),multiplayerLimits:multiplayerLimits(row),themes:(row.themes||[]).map(x=>x.name),turkishSupport:[...new Set((row.language_supports||[]).filter(x=>/^tr(?:-|$)/i.test(x.language?.locale||'')).map(x=>x.language_support_type?.name).filter(Boolean))],websites:(row.websites||[]).map(x=>x.url).filter(x=>typeof x==='string'),...decodeGameScores(row),genres:(row.genres||[]).map(g=>g.name),platforms:(row.platforms||[]).map(p=>p.abbreviation||p.name),developers:(row.involved_companies||[]).filter(c=>c.developer).map(c=>c.company?.name).filter(Boolean),publishers:(row.involved_companies||[]).filter(c=>c.publisher).map(c=>c.company?.name).filter(Boolean),ratings:(row.age_ratings||[]).filter(a=>a.organization?.name&&a.rating_category?.rating).map(a=>({organization:a.organization.name,rating:a.rating_category.rating})),type:row.game_type?.type||'',parentId:Number.isSafeInteger(row.parent_game)?row.parent_game:row.parent_game?.id||null,parentAliases,relatedIdentities:['remakes','remasters','expansions','dlcs'].flatMap(kind=>(row[kind]||[]).filter(r=>r?.id&&r?.name).map(r=>({id:r.id,name:r.name,kind}))),versionParent:row.version_parent?.id||null,...profileMedia(row)}};
}
export function gameAliases(game,id=game.id){return [game.name,...(game.aliases||[])].map(name=>({game_id:id,normalized:normalize(name),canonical:normalize(game.name),igdb_id:game.id,parentId:game.metadata?.parentId,type:game.metadata?.type,parentAliases:game.metadata?.parentAliases||[],relatedIdentities:game.metadata?.relatedIdentities||[]}));}
export function exactRows(rows,query){const n=normalize(query);return rows.filter(row=>[row.name,...(row.alternative_names||[]).map(a=>a.name)].some(name=>normalize(name)===n));}
// Only verified direct DLC/update families may disambiguate a shared alias.
export function selectExact(rows,query,articles=[],detector=ruleDetector){
 const matches=exactRows(rows,query);if(matches.length===1)return decodeGame(matches[0]);
 const main=matches.filter(r=>r.game_type?.type==='Main Game'&&normalize(r.name)===normalize(query));
 if(main.length!==1||!matches.every(r=>r.id===main[0].id||((r.parent_game?.id||r.parent_game)===main[0].id&&['Update','DLC','DLC / Add-on','Expansion'].includes(r.game_type?.type))))return null;
 const games=matches.map(row=>decodeGame(row.id===main[0].id?row:{...row,parent_game:main[0]}));
 const aliases=games.flatMap(game=>gameAliases(game)),selected=new Set();
 for(const article of articles){const decision=validateDetection(detector.detect(article,aliases));if(decision.gameId)selected.add(decision.gameId);}
 return selected.size===1?games.find(g=>g.id===[...selected][0]):null;
}
export function createIGDB({clientId=process.env.IGDB_CLIENT_ID,clientSecret=process.env.IGDB_CLIENT_SECRET,fetcher=fetch,clock=Date.now,onRequest=(_status)=>{}}={}){
 let token='',expires=0;
 async function request(url,options){let status=0;try{const response=await fetcher(url,{...options,signal:AbortSignal.timeout(4000)});status=response.status;if(!response.ok)throw Object.assign(new Error(status===401||status===403?'igdb-auth':'igdb-http'),{status,retryAfter:Number(response.headers.get('retry-after')||0)});return await response.json();}finally{onRequest(status);}}
 async function query(endpoint,body){
 if(!clientId||!clientSecret)throw Object.assign(new Error('igdb-unconfigured'),{status:401});
 // Token acquisition occupies its own worker cycle, preserving the persisted rate gate.
 if(!token||expires<=clock()){const data=await request('https://id.twitch.tv/oauth2/token',{method:'POST',body:new URLSearchParams({client_id:clientId,client_secret:clientSecret,grant_type:'client_credentials'})});if(!data.access_token)throw new Error('igdb-auth');token=data.access_token;expires=clock()+Math.max(0,Number(data.expires_in)-60)*1000;return {tokenReady:true};}
 try{return await request('https://api.igdb.com/v4/'+endpoint,{method:'POST',headers:{'Client-ID':clientId,Authorization:`Bearer ${token}`,'Content-Type':'text/plain'},body});}catch(error){if(error.status===401){token='';expires=0;}throw error;}
 }
 return {
  configured:!!clientId&&!!clientSecret,supportsExactSearch:true,
  games(value,{exact=false}={}){
   const filter=typeof value==='number'?`where id = ${value};`:exact?`where name ~ ${JSON.stringify(String(value).slice(0,120))} | alternative_names.name ~ ${JSON.stringify(String(value).slice(0,120))};`:`search ${JSON.stringify(String(value).slice(0,120))};`;
   return query('games',`fields ${IGDB_FIELDS}; ${filter} limit 20;`);
  },
  gameTimeToBeat(id){
   return query('game_time_to_beats',`fields game_id,hastily,normally,completely,count; where game_id = ${id}; limit 1;`);
  },
  gameScores(ids){
   return query('games',`fields id,rating,rating_count,aggregated_rating,aggregated_rating_count; where id = (${ids.join(',')}); limit 100;`);
  },
  popularGames(offset){
   return query('popularity_primitives',`fields game_id; where popularity_type = 4; sort value desc; limit 100; offset ${offset};`);
  },
  calendarGames({ids,cursor},now){
   const filter=ids?'id = ('+ids.join(',')+')':'id > '+cursor+' & (release_dates.date >= '+Math.floor(now/1000-86400)+' | release_dates.date_format = 7)';
   return query('games',`fields ${IGDB_FIELDS},release_dates.date_format.format,game_status.status,themes.id,keywords.name; where ${filter} & version_parent = null & themes != (42); sort id asc; limit 20;`);
  },
  catalogGames(after){
   return query('games',`fields ${IGDB_FIELDS},themes.id,keywords.name; where id > ${after} & themes != (42) & version_parent = null & first_release_date > 0; sort id asc; limit 25;`);
  },
  bulkGameDetails(ids){
   return query('games',`fields ${IGDB_FIELDS},themes.id,keywords.name; where id = (${ids.join(',')}) & themes != (42); limit 25;`);
  },
 };
}

export function providerAvailable(){
 return process.env.ARENA_IGDB_AVAILABLE==='1'||(process.env.ARENA_IGDB_AVAILABLE!=='0'&&!!process.env.IGDB_CLIENT_ID&&!!process.env.IGDB_CLIENT_SECRET);
}
