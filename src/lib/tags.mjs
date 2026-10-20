import {db,one,all,run} from './db.mjs';
import {slugify} from './core.mjs';
const fail=(error,status=400)=>({error,status});
const validId=id=>Number.isSafeInteger(id)&&id>0;
export function tagInput(input){
 const name=String(input.name||'').normalize('NFC').trim().replace(/^#+/,'').trim();
 const raw=String(input.normalized||'').normalize('NFC').trim();
 const normalized=(raw||slugify(name)).toLocaleLowerCase('tr');
 const description=String(input.description||'').trim();
 if(!name||name.length>120||/[,\n\r]/.test(name))return fail('Etiket adı 1–120 karakter olmalı; virgül içermemeli.');
 if(normalized.length>120||!/^([\p{L}\p{N}_-]+)$/u.test(normalized))return fail('Kısa ad yalnız harf, rakam, tire ve alt çizgi içerebilir.');
 if(['arama','harf','sayfa'].includes(normalized))return fail('Bu kısa ad etiket dizini için ayrılmış.',409);
 if(description.length>600)return fail('Açıklama en fazla 600 karakter olabilir.');
 return {name,normalized,description,letter:normalized[0]};
}
export function saveTag(input){
 const id=Number(input.id||0);if(id!==0&&!validId(id))return fail('Geçersiz etiket.');
 if(id&&!one('SELECT id FROM tags WHERE id=?',id))return fail('Etiket bulunamadı.',404);
 const tag=tagInput(input);if(tag.error)return tag;
 if(one('SELECT id FROM tags WHERE normalized=? AND id<>?',tag.normalized,id))return fail('Bu kısa ad başka bir etikette kullanılıyor.',409);
 if(all('SELECT id,name FROM tags WHERE id<>?',id).some(t=>t.name.normalize('NFC').toLocaleLowerCase('tr')===tag.name.toLocaleLowerCase('tr')))return fail('Bu etiket adı zaten kullanılıyor.',409);
 if(id)run('UPDATE tags SET name=?,normalized=?,letter=?,description=? WHERE id=?',tag.name,tag.normalized,tag.letter,tag.description,id);
 else return {id:Number(run('INSERT INTO tags(name,normalized,letter,description,source_usage_count,created_at) VALUES(?,?,?,?,0,?)',tag.name,tag.normalized,tag.letter,tag.description,Math.floor(Date.now()/1000)).lastInsertRowid)};
 return {id};
}
export function deleteTags(values){
 const ids=[...new Set(values.map(Number))];
 if(!ids.length||ids.length>100||ids.some(id=>!validId(id)))return fail('Silmek için 1–100 etiket seçin.');
 db.exec('BEGIN IMMEDIATE');
 try{
  if(ids.some(id=>!one('SELECT id FROM tags WHERE id=?',id))){db.exec('ROLLBACK');return fail('Seçilen etiketlerden biri artık mevcut değil. Listeyi yenileyin.',409);}
  for(const id of ids){run('DELETE FROM source_hashtag_relations WHERE tag_id=?',id);run('DELETE FROM post_tags WHERE tag_id=?',id);run('DELETE FROM tags WHERE id=?',id);}
  db.exec('COMMIT');return {deleted:ids.length};
 }catch(error){db.exec('ROLLBACK');throw error;}
}
/** @returns {{tags?:{id?:number,name:string,normalized:string,description?:string,letter?:string}[],error?:string,status?:number}} */
export function parsePostTags(value){
 const names=String(value).split(',').map(name=>name.normalize('NFC').trim().replace(/^#+/,'').trim()).filter(Boolean);
 if(names.length>50)return fail('Bir habere en fazla 50 etiket ekleyin.');
 const existing=all('SELECT id,name,normalized FROM tags'),result=[];
 for(const name of names){
  const found=existing.find(t=>t.name.replace(/^#+/,'').normalize('NFC').toLocaleLowerCase('tr')===name.toLocaleLowerCase('tr')||t.normalized===name.toLocaleLowerCase('tr'));
  const tag=found||tagInput({name});if(tag.error)return tag;
  if(!found&&existing.some(t=>t.normalized===tag.normalized))return fail('Bu etiketin kısa adı zaten kullanılıyor. Aramadan mevcut etiketi seçin.',409);
  if(!result.some(t=>t.normalized===tag.normalized))result.push(tag);
 }
 return {tags:result};
}
// Called inside the article transaction, so assignments and article save succeed together.
export function replacePostTags(postId,tags){
 run('DELETE FROM post_tags WHERE post_id=?',postId);
 for(const tag of tags){
  const id=tag.id||one('SELECT id FROM tags WHERE normalized=?',tag.normalized)?.id||saveTag(tag).id;
  if(!id)throw new Error('Etiket kaydedilemedi.');
  run('INSERT OR IGNORE INTO post_tags(post_id,tag_id) VALUES(?,?)',postId,id);
 }
}

/** @returns {{tags?:{id?:number,name:string,normalized:string,description?:string,letter?:string}[],error?:string,status?:number}} */
export function parseTagSelection(form){
 const ids=[...new Set(form.getAll('tag_ids').map(Number))],names=form.getAll('new_tags');
 if(ids.length+names.length>50)return fail('Bir habere en fazla 50 etiket ekleyin.');
 if(ids.some(id=>!validId(id)))return fail('Geçersiz etiket seçimi.');
 const tags=[];
 for(const id of ids){
  const tag=one('SELECT id,name,normalized FROM tags WHERE id=?',id);
  if(!tag)return fail('Seçilen etiket artık mevcut değil. Etiket listesini yenileyin.',409);
  tags.push(tag);
 }
 for(const name of names){
  const validated=tagInput({name});if(validated.error)return validated;
  const parsed=parsePostTags(name);if(parsed.error)return parsed;
  for(const tag of parsed.tags){
   const duplicate=tags.find(t=>t.normalized===tag.normalized);
   if(duplicate&&duplicate.name.replace(/^#+/,'').toLocaleLowerCase('tr')!==tag.name.replace(/^#+/,'').toLocaleLowerCase('tr'))return fail('Eklenen etiketlerin kısa adları çakışıyor. Farklı bir ad seçin.',409);
   if(!duplicate)tags.push(tag);
  }
 }
 return {tags};
}
