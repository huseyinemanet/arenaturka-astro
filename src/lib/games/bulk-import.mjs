import {randomUUID} from 'node:crypto';
import {decodeGame} from './igdb.mjs';
import {putGame} from './repository.mjs';

export const bulkTarget=500;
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

export function startBulkPreview(db){
 db.prepare("DELETE FROM settings WHERE key GLOB 'game_bulk_candidate:*'").run();
 return save(db,{id:randomUUID(),status:'previewing',offset:0,pending:[],seen:0,eligible:0,existing:0,filtered:0,review:0,added:0,skipped:0,processed:0,selected:[]});
}

function bulkCandidates(db,id){
 return db.prepare("SELECT value FROM settings WHERE key GLOB ? ORDER BY json_extract(value,'$.position')").all(rowsPrefix+id+':*')
  .map(({value})=>JSON.parse(value));
}

export function confirmBulkImport(db,state,ids){
 const available=new Set(bulkCandidates(db,state.id).filter(row=>!row.review).map(row=>row.game.id));
 if(!ids.length||ids.length>bulkTarget||ids.some(id=>!available.has(id)))return null;
 return save(db,{...state,status:'importing',selected:ids});
}

export function bulkPublicState(db,state,includeRows=false){
 if(!state)return null;
 const {id,status,seen,eligible,existing,filtered,review,added,skipped,processed,selected}=state;
 return {id,status,seen,eligible,existing,filtered,review,added,skipped,processed,target:bulkTarget,total:selected.length,...(includeRows&&state.status==='ready'?{
  candidates:bulkCandidates(db,state.id).map(({game,review})=>({
   id:game.id,name:game.name,coverId:game.coverId,year:new Date(game.metadata.firstReleaseDate*1000).getUTCFullYear(),
   platforms:game.metadata.platforms.slice(0,4),review,
  })),
 }:{})};
}

function classify(row,now){
 if(!row||!eligibleTypes.has(row.game_type?.type)||row.version_parent||
  !Number.isFinite(row.first_release_date)||row.first_release_date<=0||row.first_release_date>now/1000||
  row.themes?.some(theme=>Number(theme?.id??theme)===42||/^erotic$/i.test(theme?.name||'')))return null;
 let game;
 try{game=decodeGame(row);}catch{return null;}
 const review=[row.name,row.summary,row.storyline,...(row.keywords||[]).map(keyword=>keyword.name)]
  .some(text=>explicit.test(text||''));
 return {game,review};
}

export async function fetchBulkStep(api,state){
 if(!state.pending.length)return {rank:await api.popularGames(state.offset)};
 return {details:await api.bulkGameDetails(state.pending.slice(0,detailBatch))};
}

function sameState(db,state){
 const current=readBulkImport(db);
 return current?.id===state.id&&current.status===state.status;
}

// Called inside the leased worker commit. Results and cursor advance together.
export function applyBulkStep(db,state,{rank,details},now){
 if(!sameState(db,state)||rank?.tokenReady||details?.tokenReady)return;
 const exists=db.prepare('SELECT 1 FROM games WHERE igdb_id=?');
 if(rank){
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
  const insert=db.prepare('INSERT OR IGNORE INTO settings(key,value) VALUES(?,?)');
  for(const [index,id] of ids.entries()){
   if(state.eligible>=bulkTarget)break;
   if(exists.get(id)){state.existing++;continue;}
   const row=classify(byId.get(id),now);
   if(!row){state.filtered++;continue;}
   if(row.review&&state.review>=bulkTarget)continue;
   if(!insert.run(rowsPrefix+state.id+':'+id,JSON.stringify({...row,position:position+index})).changes)continue;
   if(row.review)state.review++;
   else state.eligible++;
  }
 }
 if(state.eligible>=bulkTarget||(state.exhausted&&!state.pending.length)){
  state.status='ready';
  state.pending=[];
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
  if(!row||row.review||row.game.id!==id||row.game.metadata.themes.some(theme=>/^erotic$/i.test(theme))||exists.get(id))state.skipped++;
  else{putGame(db,row.game,now);state.added++;}
 }
 state.processed+=ids.length;
 if(state.processed===state.selected.length)state.status='done';
 save(db,state);
}
