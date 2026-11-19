import {all} from './db.mjs';
import {normalize} from './games/detection.mjs';
import {igdbImage} from './game-profile-presentation';

export const categoryCoverUrl=(id:string)=>igdbImage(id,'t_1080p');

export function categoryCoverSuggestions(name:string):string[]{
 const games=all<{cover_id:string;metadata:string}>(`SELECT g.cover_id,g.metadata FROM games g
 WHERE EXISTS(SELECT 1 FROM game_aliases a WHERE a.game_id=g.id AND a.normalized=?)
 LIMIT 2`,normalize(name));
 if(games.length!==1)return [];
 const game=games[0];
 let screenshots:unknown;
 try{screenshots=JSON.parse(game.metadata)?.screenshots;}catch{}
 const ids=[...(Array.isArray(screenshots)?screenshots:[]),game.cover_id];
 return [...new Set(ids.filter((id):id is string=>typeof id==='string'&&/^[a-zA-Z0-9_]{3,40}$/.test(id)))].slice(0,12);
}
