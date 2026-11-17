import {run,one,db} from '../db.mjs';
import {writeDatabase} from '../db-write.mjs';
import {validCover} from '../asset-identity.mjs';
import {profileKey,gameBySlug} from '../games/profiles.mjs';
import type {ManagementActionInput} from './types';

// Editorial fields shown on a public game profile. They sit beside the IGDB metadata and never replace it.
export async function gamesAction({form,action,redirect,request}:ManagementActionInput):Promise<Response | undefined>{
 if(action!=='save-game-profile')return undefined;
 const id=Number(form.get('game_id'));
 if(!Number.isSafeInteger(id)||id<1||!one('SELECT id FROM games WHERE id=?',id))return new Response('Oyun bulunamadı',{status:404});
 const summary=String(form.get('summary')||'').trim(),note=String(form.get('note')||'').trim(),hero=String(form.get('hero')||'').trim();
 if(summary.length>1500||note.length>1000)return new Response('Metin çok uzun',{status:400});
 if(hero&&!validCover(hero))return new Response('Geçerli bir medya veya Cloudinary bağlantısı girin',{status:400});
 await writeDatabase(()=>{
  if(!summary&&!note&&!hero)run('DELETE FROM settings WHERE key=?',profileKey(id));
  else run('INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value',profileKey(id),JSON.stringify({summary,note,hero}));
 },{signal:request.signal});
 const slug=String(form.get('slug')||''),game=gameBySlug(db,slug);
 return redirect(game?'/oyun/'+game.slug+'?kaydedildi=1':'/oyunlar',303);
}
