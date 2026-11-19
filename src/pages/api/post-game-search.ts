import type {APIRoute} from 'astro';
import {db} from '../../lib/db.mjs';
import {visibleGameArticles} from '../../lib/games/profiles.mjs';
import {normalize} from '../../lib/games/detection.mjs';
import {localizedGenres} from '../../lib/game-card-presentation';

export const GET:APIRoute=({locals,url})=>{
 if(!locals.admin)return new Response(null,{status:403});
 const query=(url.searchParams.get('q')||'').trim().slice(0,120);
 const like=(value:string)=>value.replace(/[\\%_]/g,'\\$&');
 const normalized=normalize(query);
 const games=db.prepare(`
  SELECT g.id,
   COALESCE(NULLIF(json_extract(s.value,'$.name'),''),g.name) name,
   COALESCE(NULLIF(json_extract(s.value,'$.cover'),''),'') cover,
   g.cover_id,COALESCE(json_extract(s.value,'$.metadata.genres'),json_extract(g.metadata,'$.genres'),'[]') genres
  FROM games g LEFT JOIN settings s ON s.key='game_profile:'||g.id
  WHERE ?='' OR g.name LIKE ? ESCAPE '\\' OR json_extract(s.value,'$.name') LIKE ? ESCAPE '\\'
   OR (?<>'' AND EXISTS(SELECT 1 FROM game_aliases a WHERE a.game_id=g.id AND a.normalized LIKE ? ESCAPE '\\'))
  ORDER BY COALESCE(NULLIF(INSTR(LOWER(COALESCE(NULLIF(json_extract(s.value,'$.name'),''),g.name)),LOWER(?)),0),2147483647),
   (SELECT COUNT(*) ${visibleGameArticles} AND pg.game_id=g.id) DESC,g.id DESC LIMIT 12
 `).all(query,'%'+like(query)+'%','%'+like(query)+'%',normalized,'%'+like(normalized)+'%',query)
 .map(({id,name,cover,cover_id,genres})=>({id,name,cover:cover||(cover_id?'https://images.igdb.com/igdb/image/upload/t_cover_small/'+cover_id+'.jpg':''),genres:localizedGenres(JSON.parse(genres)).slice(0,3)}));
 return Response.json({games},{headers:{'Cache-Control':'no-store'}});
};
