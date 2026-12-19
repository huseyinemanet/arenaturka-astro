import {publicProjection} from './projection-cache.mjs';
import {genres,modes} from './taxonomy.mjs';

export const searchKey = value => value.toLocaleLowerCase('tr-TR').replaceAll('ı','i');

// One copy of the public filter fields per game across all platforms.
// The index has no member IDs, follow lists, search terms or request keys.
export function calendarIndex(db){
  return publicProjection(db,'calendar','filters',()=>{
    const games=new Map();
    const options=[new Set(),new Set()];
    const rows=db.prepare(`SELECT g.id, g.name, json_extract(p.value,'$.name') title,
      coalesce(json_extract(p.value,'$.price.free'),json_extract(price.value,'$.free')) free,
      json_extract(g.metadata,'$.genres','$.gameModes','$.turkishSupport') traits,
      json_extract(p.value,'$.metadata') edits
      FROM games g
      LEFT JOIN settings p ON p.key='game_profile:'||g.id
      LEFT JOIN settings price ON price.key='game_price:'||g.id
      WHERE EXISTS (SELECT 1 FROM game_releases r WHERE r.game_id=g.id
                    AND r.hidden=0 AND r.state<>'canceled')`).iterate();
    for(const row of rows){
      const [tags,play,languages]=JSON.parse(row.traits);
      const edit=JSON.parse(row.edits||'{}');
      const title=row.title||row.name;
      const game={
        title, search:searchKey(title),free:row.free,
        genres:(edit.genres||tags||[]).map(t=>genres[t]||t),
        modes:(edit.gameModes||play||[]).map(t=>modes[t]||t),
        tr:edit.turkishSupport||languages||[],
      };
      for(const tag of game.genres)options[0].add(tag);
      for(const mode of game.modes)options[1].add(mode);
      games.set(row.id,game);
    }
    const releases=[];
    const entries=db.prepare(`WITH followers AS (SELECT game_id,count(*) n FROM game_follows GROUP BY game_id),
      articles AS (SELECT game_id,count(*) n FROM post_games GROUP BY game_id)
      SELECT r.id,r.game_id,r.period,r.platform,r.kind,r.state,r.pinned,
        coalesce(f.n,0) followers,coalesce(a.n,0) articles
      FROM game_releases r JOIN games g ON g.id=r.game_id
      LEFT JOIN followers f ON f.game_id=r.game_id LEFT JOIN articles a ON a.game_id=r.game_id
      WHERE r.hidden=0 AND r.state<>'canceled' ORDER BY r.period,r.pinned DESC,g.name,r.id`).iterate();
    for(const r of entries)releases.push({...r,game:games.get(r.game_id)});
    return {releases, options:options.map(values=>[...values].sort((a,b)=>a.localeCompare(b,'tr')).map(x=>[x,x]))};
  });
}

// Select sidebar winners from the complete filtered order, prior to pagination.
export function sidebarGroups(list,now){
  const popular=new Map(),featured=[];
  for(const r of list){
    if(r.period>=now && r.state!=='released' && r.followers)popular.set(r.game_id,r);
    if(r.period<=now || r.period.length!==10)continue;
    const i=featured.findIndex(other=>other.pinned<r.pinned || (other.pinned===r.pinned && other.articles<r.articles));
    if(i>=0)featured.splice(i,0,r);
    else if(featured.length<4)featured.push(r);
    if(featured.length>4)featured.pop();
  }
  return {popular:[...popular.values()].sort((a,b)=>b.followers-a.followers).slice(0,5),featured};
}
