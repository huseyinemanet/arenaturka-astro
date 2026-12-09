import {randomUUID} from 'node:crypto';
import {run,one,db} from '../db.mjs';
import {writeDatabase} from '../db-write.mjs';
import {validCover} from '../asset-identity.mjs';
import {profileKey,gameBySlug,readProfileRecord} from '../games/profiles.mjs';
import {removeCatalogGame} from '../games/repository.mjs';
import {storeLinks} from '../game-card-presentation';
import {editorialFields,metadataFields,priceField,parseProfileFields} from '../games/profile-fields.mjs';
import type {ManagementActionInput} from './types';

// Store editorial overrides independently of the provider refresh worker.
export async function gamesAction({form,action,redirect,request}:ManagementActionInput):Promise<Response | undefined>{
 if(action!=='save-game-profile'&&action!=='delete-game')return undefined;
 const id=Number(form.get('game_id'));
 if(action==='delete-game'){
  const igdbId=Number(form.get('igdb_id')),updatedAt=Number(form.get('updated_at'));
  if(!Number.isSafeInteger(id)||id<1||!Number.isSafeInteger(igdbId)||igdbId===0||
   !form.has('updated_at')||!Number.isSafeInteger(updatedAt)||!form.has('profile_revision'))return new Response('Geçersiz oyun kaydı.',{status:400});
  const result=await writeDatabase(()=>{
   const game=one<{igdb_id:number;updated_at:number}>('SELECT igdb_id,updated_at FROM games WHERE id=?',id);
   if(!game)return {error:'Oyun bulunamadı.',status:404};
   if(game.igdb_id!==igdbId||game.updated_at!==updatedAt||
    String(readProfileRecord(db,id).revision||'')!==String(form.get('profile_revision')))
    return {error:'Oyun kaydı değişti. Sayfayı yenileyip tekrar dene.',status:409};
   removeCatalogGame(db,id,igdbId);
   return {status:303};
  },{signal:request.signal});
  return result.error?new Response(result.error,{status:result.status}):redirect('/admin/oyunlar?silindi=1',303);
 }
 if(!Number.isSafeInteger(id)||id<1||!one('SELECT id FROM games WHERE id=?',id))return new Response('Oyun bulunamadı',{status:404});
 if(form.has('profile_revision')){
  let fields;
  let metadata;
  try {
   // Unchanged source text stays linked to IGDB, even if a refresh ran after rendering.
   for(const name of ['summary','storyline']){
    const baseline=form.get(name+'_source');
    if(typeof baseline==='string'&&String(form.get(name)||'').trim()===baseline.trim())form.delete(name);
   }
   fields=parseProfileFields(form,{...editorialFields,price:priceField});
   metadata=parseProfileFields(form,metadataFields);
   if(metadata.websites?.some(url=>!storeLinks([url]).length))throw new Error('Geçerli bir mağaza ürün bağlantısı girin.');
  } catch(error) {
   return new Response(error instanceof Error?error.message:'Geçersiz profil bilgisi',{status:400});
  }
  const result=await writeDatabase(()=>{
   if(!one('SELECT id FROM games WHERE id=?',id))return {error:'Oyun bulunamadı',status:404};
   const current=readProfileRecord(db,id);
   if(String(current.revision||'')!==String(form.get('profile_revision')||''))return {error:'Profil değişti. Sayfayı yenileyip tekrar deneyin.',status:409};
   run('INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value',
    profileKey(id),JSON.stringify({...fields,metadata,revision:randomUUID()}));
   return {status:303};
  },{signal:request.signal});
  return result.error?new Response(result.error,{status:result.status}):redirect('/admin/oyunlar?oyun='+id+'&kaydedildi=1',303);
 }
 const summary=String(form.get('summary')||'').trim(),note=String(form.get('note')||'').trim(),hero=String(form.get('hero')||'').trim();
 if(summary.length>1500||note.length>1000)return new Response('Metin çok uzun',{status:400});
 if(hero&&!validCover(hero))return new Response('Geçerli bir medya veya Cloudinary bağlantısı girin',{status:400});
 await writeDatabase(()=>{
  const current=readProfileRecord(db,id);
  if(!summary&&!note&&!hero&&!current.metadata){run('DELETE FROM settings WHERE key=?',profileKey(id));return;}
  run('INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value',profileKey(id),JSON.stringify({...current,summary,note,hero,revision:randomUUID()}));
 },{signal:request.signal});
 const slug=String(form.get('slug')||''),game=gameBySlug(db,slug);
 return redirect(game?'/oyun/'+game.slug+'?kaydedildi=1':'/oyunlar',303);
}
