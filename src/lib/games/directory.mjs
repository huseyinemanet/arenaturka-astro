import {slugify} from '../core.mjs';

const stateSql=`SELECT w.next_id,r.revision FROM game_directory_work w
  JOIN game_projection_revision r ON r.domain='slugs' WHERE w.id=1`;
export function directoryReady(db){
  return db.prepare('SELECT next_id FROM game_directory_work WHERE id=1').get()?.next_id===null;
}

// The legacy algorithm reserves names in ID order. A change may affect
// arbitrarily many later collisions. Recompute only the unverified suffix.
// Do normalization and collision probes outside the writer transaction.
export function advanceDirectory(db,limit=256){
  if(!Number.isSafeInteger(limit)||limit<1||limit>512||db.isTransaction)throw new Error('Invalid directory batch');
  const state=db.prepare(stateSql).get();
  if(state.next_id===null)return false;
  const rows=db.prepare(`SELECT g.id,g.name,g.igdb_id,d.name old_name,d.slug old_slug
    FROM games g LEFT JOIN game_directory d ON d.game_id=g.id
    WHERE g.id>=? ORDER BY g.id LIMIT ?`).all(state.next_id,limit+1);
  const next=rows.length>limit?rows.pop().id:null;
  const taken=db.prepare('SELECT 1 FROM game_directory WHERE slug=? AND game_id<?');
  const reserved=new Set();
  const updates=[];
  for(const row of rows){
    let slug=slugify(row.name)||'oyun';
    while(reserved.has(slug)||taken.get(slug,state.next_id))slug+='-'+row.igdb_id;
    reserved.add(slug);
    if(slug!==row.old_slug||row.name!==row.old_name)updates.push([row.id,row.name,slug]);
  }
  db.exec('BEGIN IMMEDIATE');
  try{
    const current=db.prepare(stateSql).get();
    if(current.next_id!==state.next_id||current.revision!==state.revision){
      db.exec('ROLLBACK');
      return true;
    }
    // A conflicting slug can belong only to an unverified later row.
    const put=db.prepare('INSERT OR REPLACE INTO game_directory(game_id,name,slug) VALUES(?,?,?)');
    for(const update of updates)put.run(...update);
    db.prepare('UPDATE game_directory_work SET next_id=? WHERE id=1').run(next);
    db.exec('COMMIT');
    return next!==null;
  }finally{if(db.isTransaction)db.exec('ROLLBACK');}
}

export function indexedSlugs(db){
  const lookup=db.prepare('SELECT slug FROM game_directory WHERE game_id=?');
  return {get:id=>lookup.get(id)?.slug};
}

// Only games with visible coverage precede the alphabetical tail. Avoid
// joining, loading or sorting the whole games table for either segment.
export function directoryRows(db,coverage,total,limit,offset){
  const covered=db.prepare(`${coverage}
    SELECT c.game_id id,c.n count,c.latest_at FROM coverage c
    JOIN game_directory d ON d.game_id=c.game_id
    ORDER BY c.n DESC,c.latest_at DESC,d.name,d.game_id`).all();
  const selected=covered.slice(offset,offset+limit);
  const take=Math.min(limit,total-offset)-selected.length;
  if(take>0){
    // Traverse the nearest end of the same covering index. The editorial
    // prefix can occupy part of the first page of alphabetical results.
    const before=Math.max(0,offset-covered.length);
    const after=total-covered.length-before-take;
    const reverse=after<before;
    const order=reverse?'name DESC,game_id DESC':'name,game_id';
    const tail=db.prepare(`SELECT game_id id,0 count,NULL latest_at
      FROM game_directory INDEXED BY game_directory_order
      WHERE game_id NOT IN (SELECT value FROM json_each(?))
      ORDER BY ${order} LIMIT ? OFFSET ?`).all(
        JSON.stringify(covered.map(g=>g.id)),take,reverse?after:before);
    selected.push(...(reverse?tail.reverse():tail));
  }
  const read=db.prepare(`SELECT g.id,g.name,g.cover_id,p.value profile_record
    FROM games g LEFT JOIN settings p ON p.key='game_profile:'||g.id WHERE g.id=?`);
  return selected.map(row=>({...read.get(row.id),...row}));
}
