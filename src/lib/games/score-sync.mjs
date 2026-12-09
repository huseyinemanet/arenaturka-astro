import {randomUUID} from 'node:crypto';
import {decodeGameScores} from './igdb.mjs';

const stateKey='game_score_sync';

export function readScoreSync(db){
 const row=db.prepare('SELECT value FROM settings WHERE key=?').get(stateKey);
 return row?JSON.parse(row.value):null;
}

function save(db,state){
 db.prepare('INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value')
  .run(stateKey,JSON.stringify(state));
 return state;
}

export function startScoreSync(db){
 const {total,maxId}=db.prepare('SELECT COUNT(*) total,COALESCE(MAX(id),0) maxId FROM games WHERE igdb_id>0').get();
 return save(db,{id:randomUUID(),status:total?'running':'done',total,maxId,cursor:0,processed:0,changed:0,unchanged:0,unavailable:0,missing:0,failures:0});
}

export function scoreSyncBatch(db,state){
 return db.prepare('SELECT id,igdb_id FROM games WHERE igdb_id>0 AND id>? AND id<=? ORDER BY id LIMIT 100').all(state.cursor,state.maxId);
}

const isCurrent=(db,state)=>{
 const current=readScoreSync(db);
 return current?.id===state.id&&current.status==='running'&&current.cursor===state.cursor;
};

export function saveScoreBatch(db,state,batch,rows){
 if(rows?.tokenReady||!isCurrent(db,state))return;
 if(!Array.isArray(rows))throw new Error('invalid-provider-data');
 const scores=new Map(rows.map(row=>[row.id,decodeGameScores(row)]));
 const current=db.prepare('SELECT metadata FROM games WHERE id=? AND igdb_id=?');
 const update=db.prepare('UPDATE games SET metadata=? WHERE id=? AND igdb_id=?');
 for(const {id,igdb_id} of batch){
  const record=current.get(id,igdb_id),source=scores.get(igdb_id);
  if(!record||!source)state.unavailable++;
  else{
   const metadata=JSON.parse(record.metadata);
   if(!source.userScore||!source.criticScore)state.missing++;
   let changed=false;
   for(const key of ['userScore','criticScore']){
    const score=source[key],previous=metadata[key];
    if(!score||previous?.value===score.value&&previous?.count===score.count)continue;
    metadata[key]=score;
    changed=true;
   }
   if(changed){update.run(JSON.stringify(metadata),id,igdb_id);state.changed++;}
   else state.unchanged++;
  }
 }
 state.processed+=batch.length;
 state.cursor=batch.at(-1)?.id??state.maxId;
 state.failures=0;
 if(batch.length<100||state.cursor>=state.maxId||state.processed>=state.total){
  state.unavailable+=Math.max(0,state.total-state.processed);
  state.processed=state.total;
  state.status='done';
 }
 save(db,state);
}

export function failScoreBatch(db,state,{auth,rateLimited}){
 if(!isCurrent(db,state)||rateLimited)return;
 const failures=state.failures+1;
 save(db,{...state,failures,status:auth||failures>=3?'error':'running'});
}
