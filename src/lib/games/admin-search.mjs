import {decodeGame} from './igdb.mjs';

export const searchPrefix='game_admin_search:';
export function nextAdminSearch(db,now){
 return db.prepare(`SELECT key,value FROM settings WHERE key LIKE 'game_admin_search:%'
  AND json_extract(value,'$.expires')>? AND json_extract(value,'$.status')='pending'
  ORDER BY json_extract(value,'$.expires') LIMIT 1`).get(now);
}

export function finishAdminSearch(db,row,results,status='ready'){
 const search=JSON.parse(row.value);
 db.prepare('UPDATE settings SET value=? WHERE key=? AND value=?')
  .run(JSON.stringify({...search,status,results}),row.key,row.value);
}

export function decodeAdminResults(rows){
 return rows.slice(0,12).flatMap(row=>{
  try{return [decodeGame(row)];}catch{return [];}
 });
}
