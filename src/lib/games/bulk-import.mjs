import {randomUUID} from 'node:crypto';
import {decodeGame} from './igdb.mjs';
import {putGame,isCatalogGameExcluded} from './repository.mjs';

export const bulkTarget=500;
export const bulkSizes=[100,250,bulkTarget];
export const bulkSources=['catalog','popular'];
const catalogCursorKey='game_bulk_catalog_cursor';
const stateKey='game_bulk_import';
const rowsPrefix='game_bulk_candidate:';
const maxRank=3000;
const rankPage=100;
const detailBatch=25;
const eligibleTypes=new Set(['Main Game','Remake','Remaster']);
const explicit=/\b(?:porn(?:ography|ographic)?|hentai|erotic(?:a)?|sex(?:ual)? (?:simulator|game)|adult[- ]only)\b/i;

export function readBulkImport(db){
 const record=db.prepare('SELECT value FROM settings WHERE key=?').get(stateKey);
 return record?JSON.parse(record.value):null;
}

function save(db,state){
 db.prepare('INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').run(stateKey,JSON.stringify(state));
 return state;
}

function saveCatalogCursor(db,state){
 db.prepare('INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value')
  .run(catalogCursorKey,String(state.exhausted?0:state.cursor));
}

export function startBulkPreview(db,{source='popular',target=bulkTarget}={}){
 const cursor=source==='catalog'?Number(db.prepare('SELECT value FROM settings WHERE key=?').get(catalogCursorKey)?.value||0):0;
 db.prepare("DELETE FROM settings WHERE key GLOB 'game_bulk_candidate:*'").run();
 return save(db,{id:randomUUID(),status:'previewing',source,target,cursor,offset:0,pending:[],seen:0,eligible:0,existing:0,filtered:0,review:0,added:0,skipped:0,processed:0,selected:[]});
}

function bulkCandidates(db,id){
 return db.prepare("SELECT value FROM settings WHERE key GLOB ? ORDER BY json_extract(value,'$.position')").all(rowsPrefix+id+':*')
  .map(({value})=>JSON.parse(value));
}

export function confirmBulkImport(db,state,ids){
 const available=new Set(bulkCandidates(db,state.id).filter(row=>!row.review).map(row=>row.game.id));
 if(!ids.length||ids.length>(state.target??bulkTarget)||ids.some(id=>!available.has(id)))return null;
 return save(db,{...state,status:'importing',selected:ids});
}

export function bulkPublicState(db,state,includeRows=false){
 if(!state)return null;
 const {id,status,seen,eligible,existing,filtered,review,added,skipped,processed,selected}=state;
 return {id,status,seen,eligible,existing,filtered,review,added,skipped,processed,source:state.source??'popular',target:state.target??bulkTarget,total:selected.length,...(includeRows&&state.status==='ready'?{
  candidates:bulkCandidates(db,state.id).map(({game,review})=>({
   id:game.id,name:game.name,coverId:game.coverId,year:new Date(game.metadata.firstReleaseDate*1000).getUTCFullYear(),
   platforms:game.metadata.platforms.slice(0,4),review,
  })),
 }:{})};
}

export function classify(row,now,calendar=false){
 if(!row||(!eligibleTypes.has(row.game_type?.type)&&!(calendar&&["DLC / Addon","Expansion","Port"].includes(row.game_type?.type)))||row.version_parent||
  (!calendar&&(!Number.isFinite(row.first_release_date)||row.first_release_date<=0||row.first_release_date>now/1000))||
  row.themes?.some(theme=>Number(theme?.id??theme)===42||/^erotic$/i.test(theme?.name||'')))return null;
 let game;
 try{game=decodeGame(row);}catch{return null;}
 const review=[row.name,row.summary,row.storyline,...(row.keywords||[]).map(keyword=>keyword.name)]
  .some(text=>explicit.test(text||''));
 return {game,review};
}

export async function fetchBulkStep(api,state){
 if(state.source==='catalog')return {catalog:await api.catalogGames(state.cursor)};
 if(!state.pending.length)return {rank:await api.popularGames(state.offset)};
 return {details:await api.bulkGameDetails(state.pending.slice(0,detailBatch))};
}

function sameState(db,state){
 const current=readBulkImport(db);
 return current?.id===state.id&&current.status===state.status;
}

function addCandidate(db,state,id,raw,position,now){
 if(db.prepare('SELECT 1 FROM games WHERE igdb_id=?').get(id)){state.existing++;return;}
 if(isCatalogGameExcluded(db,id)){state.filtered++;return;}
 const row=classify(raw,now);
 if(!row){state.filtered++;return;}
 if(row.review&&state.review>=(state.target??bulkTarget))return;
 const key=rowsPrefix+state.id+':'+id;
 const inserted=db.prepare('INSERT OR IGNORE INTO settings(key,value) VALUES(?,?)').run(key,JSON.stringify({...row,position}));
 if(inserted.changes)state[row.review?'review':'eligible']++;
}

// Called inside the leased worker commit. Results and cursor advance together.
export function applyBulkStep(db,state,{rank,details,catalog},now){
 if(!sameState(db,state)||rank?.tokenReady||details?.tokenReady||catalog?.tokenReady)return;
 const target=state.target??bulkTarget;
 if(state.source==='catalog'){
  if(!Array.isArray(catalog)||catalog.length>detailBatch)throw new Error('invalid-provider-data');
  for(const raw of catalog){
   if(!Number.isSafeInteger(raw?.id)||raw.id<=state.cursor)throw new Error('invalid-provider-data');
   state.cursor=raw.id;
   state.seen++;
   addCandidate(db,state,raw.id,raw,state.seen,now);
   if(state.eligible>=target)break;
  }
  state.exhausted=catalog.length===0||(catalog.length<detailBatch&&state.cursor===catalog.at(-1).id);
 }else if(rank){
  const exists=db.prepare('SELECT 1 FROM games WHERE igdb_id=?');
  if(!Array.isArray(rank))throw new Error('invalid-provider-data');
  const pending=[];
  for(const {game_id:id} of rank){
   if(!Number.isSafeInteger(id)||id<=0)continue;
   state.seen++;
   if(exists.get(id))state.existing++;
   else pending.push(id);
  }
  state.pending=[...new Set(pending)];
  state.offset+=rankPage;
  state.exhausted=rank.length<rankPage||state.offset>=maxRank;
 }else{
  if(!Array.isArray(details))throw new Error('invalid-provider-data');
  const position=state.offset-state.pending.length;
  const ids=state.pending.splice(0,detailBatch);
  const byId=new Map(details.map(row=>[row.id,row]));
  for(const [index,id] of ids.entries()){
   if(state.eligible>=target)break;
   addCandidate(db,state,id,byId.get(id),position+index,now);
  }
 }
 if(state.eligible>=target||(state.source==='catalog'&&state.seen>=maxRank)||(state.exhausted&&!state.pending.length)){
  state.status='ready';
  state.pending=[];
  if(state.source==='catalog'&&!state.eligible)saveCatalogCursor(db,state);
 }
 save(db,state);
}

export function failBulkPreview(db,state){
 if(sameState(db,state))save(db,{...state,status:'error'});
}

export function importBulkChunk(db,state,now){
 if(!sameState(db,state))return;
 const ids=state.selected.slice(state.processed,state.processed+20);
 const read=db.prepare("SELECT value FROM settings WHERE key=?");
 const exists=db.prepare('SELECT 1 FROM games WHERE igdb_id=?');
 for(const id of ids){
  const candidate=read.get(rowsPrefix+state.id+':'+id);
  const row=candidate&&JSON.parse(candidate.value);
  if(!row||row.review||row.game.id!==id||row.game.metadata.themes.some(theme=>/^erotic$/i.test(theme))||exists.get(id)||isCatalogGameExcluded(db,id))state.skipped++;
  else{putGame(db,row.game,now);state.added++;}
 }
 state.processed+=ids.length;
 if(state.processed===state.selected.length){
  state.status='done';
  if(state.source==='catalog')saveCatalogCursor(db,state);
 }
 save(db,state);
}
