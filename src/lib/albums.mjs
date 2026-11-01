import {containsPattern} from './sql-search.mjs';
import {randomBytes} from 'node:crypto';
import {db,all,one,run} from './db.mjs';
import {mediaSelection} from './media-view.mjs';
import {mediaUrl} from './asset-identity.mjs';
import {cloudinaryVariantUrl} from './images.mjs';
import {albumHtml,mapAlbumBlocks,albumReferences,ALBUM_ID} from './album-html.mjs';
/** @returns {import('./album-types').AlbumUsage[]} */
export function albumUsage(id){return all(`SELECT u.kind,u.entity_id id,coalesce(p.title,g.title,'Silinmiş içerik') title,coalesce(p.status,g.status,'deleted') status,max(u.revision=0) current,count(NULLIF(u.revision,0)) history,p.cover,m.filename,m.cloudinary_url,m.original_url FROM media_album_usage u LEFT JOIN posts p ON u.kind='post' AND p.id=u.entity_id LEFT JOIN pages g ON u.kind='page' AND g.id=u.entity_id LEFT JOIN media m ON p.cover LIKE '/media/%' AND m.filename=substr(p.cover,8) WHERE u.album_id=? GROUP BY u.kind,u.entity_id ORDER BY current DESC,title`,id).map(({cover,filename,cloudinary_url,original_url,...usage})=>{const source=filename?mediaUrl({filename,cloudinary_url,original_url}):cover;return {...usage,thumbnail:cloudinaryVariantUrl(source,160)||source||'/tema/images/fallback-160.webp'};});}
function readSnapshot(callback){if(db.isTransaction)return callback();db.exec('BEGIN');try{const result=callback();db.exec('COMMIT');return result;}catch(error){db.exec('ROLLBACK');throw error;}}
export function loadAlbums(ids){return readSnapshot(()=>loadAlbumRows(ids));}
function loadAlbumRows(ids){
 const result=new Map();ids=[...new Set(ids)].filter(id=>ALBUM_ID.test(id));if(!ids.length)return result;
 // One bounded query for album metadata and one for all memberships on this page.
 for(const a of all(`SELECT * FROM media_albums WHERE id IN (${ids.map(()=>'?')})`,...ids))result.set(a.id,{...a,items:[]});
 for(const row of all(`SELECT i.album_id,m.* FROM media_album_items i JOIN media m ON m.id=i.media_id WHERE i.album_id IN (${ids.map(()=>'?')}) ORDER BY i.album_id,i.position`,...ids))result.get(row.album_id)?.items.push(mediaSelection(row));
 return result;
}
/** @returns {import('./album-types').Album|null} */
export function loadAlbum(id){return readSnapshot(()=>{const album=loadAlbums([id]).get(id);return album?{...album,usage:albumUsage(id)}:null;});}
/** @returns {{items:import('./album-types').AlbumSummary[],total:number,page:number,pages:number}} */
export function listAlbums(q='',page=1){return readSnapshot(()=>listAlbumRows(q,page));}
function listAlbumRows(q,page){
 const limit=24,where=" WHERE (?='' OR name LIKE ? ESCAPE '!')",args=[q,containsPattern(q)];
 const total=one('SELECT count(*) n FROM media_albums'+where,...args).n;
 const pages=Math.max(1,Math.ceil(total/limit));page=Math.min(pages,Math.max(1,page));
 const rows=all(`SELECT a.*,(SELECT count(*) FROM media_album_items WHERE album_id=a.id) count,(SELECT count(*) FROM (SELECT DISTINCT kind,entity_id FROM media_album_usage WHERE album_id=a.id)) usage_count FROM media_albums a${where} ORDER BY updated_at DESC,id LIMIT ? OFFSET ?`,...args,limit,(page-1)*limit);
 const albums=loadAlbums(rows.map(r=>r.id));
 return {items:rows.map(row=>({...row,cover:albums.get(row.id)?.items[0]?.thumbnail||'',preview:albumHtml(albums.get(row.id)),items:albums.get(row.id)?.items.slice(0,6)||[]})),total,page,pages};
}
export function renderAlbums(html){if(!String(html).includes('arena-album'))return String(html);const albums=loadAlbums(albumReferences(html));return mapAlbumBlocks(html,id=>{const a=albums.get(id);return a?albumHtml(a,{runtime:true}):'';});}
// Called under the content write lock, never only before admission/retry.
export function validateAlbumContent(html){
 if(!String(html).includes('arena-album'))return {content:String(html)};
 const albums=loadAlbums(albumReferences(html));let error=null;
 const content=mapAlbumBlocks(html,id=>{const a=albums.get(id);if(!a?.items.length){error='Albüm bulunamadı veya boş. Albüm bloğunu değiştirin ya da kaldırın.';return '';}return albumHtml(a);});
 return error?{error,status:409}:{content};
}
export function saveAlbum({id='',name,mediaIds,version=0,now=Math.floor(Date.now()/1000)}){
 name=String(name||'').trim();
 if(!name||name.length>150||!Array.isArray(mediaIds)||mediaIds.length>200||new Set(mediaIds).size!==mediaIds.length||mediaIds.some(id=>!Number.isSafeInteger(id)||id<1))return {error:'Albüm adı ve en fazla 200 farklı görsel seçimi geçerli olmalı.',status:400};
 const current=id?one('SELECT * FROM media_albums WHERE id=?',id):null;
 if(id&&!current)return {error:'Albüm bulunamadı.',status:404};
 if(current&&(!Number.isSafeInteger(Number(version))||Number(version)!==current.version))return {error:'Albüm başka bir oturumda değişti. Değişikliklerin korunuyor; güncel kaydı yeni sekmede açarak karşılaştır.',status:409,conflict:true};
 if(current&&!mediaIds.length&&one('SELECT 1 FROM media_album_usage WHERE album_id=?',id))return {error:'Kullanılan albümün son görseli çıkarılamaz.',status:409};
 if(mediaIds.some(id=>!one('SELECT 1 FROM media WHERE id=?',id)))return {error:'Seçilen görsellerden biri artık kütüphanede yok.',status:409};
 if(current){run('UPDATE media_albums SET name=?,version=version+1,updated_at=? WHERE id=?',name,now,id);run('DELETE FROM media_album_items WHERE album_id=?',id);}
 else{id=randomBytes(16).toString('hex');run('INSERT INTO media_albums(id,name,created_at,updated_at) VALUES(?,?,?,?)',id,name,now,now);}
 mediaIds.forEach((mediaId,position)=>run('INSERT INTO media_album_items VALUES(?,?,?)',id,mediaId,position));
 return {id,version:(current?.version||0)+1};
}
export function deleteAlbum(id,version){
 const current=one('SELECT version FROM media_albums WHERE id=?',id);if(!current)return {error:'Albüm bulunamadı.',status:404};
 if(Number(version)!==current.version)return {error:'Albüm değişti. Güncel kaydı açın.',status:409,conflict:true};
 if(one('SELECT 1 FROM media_album_usage WHERE album_id=?',id))return {error:'Albüm içeriklerde veya sürüm geçmişinde kullanılıyor. Kullanımları albüm ekranında inceleyin.',status:409};
 run('DELETE FROM media_albums WHERE id=?',id);return {deleted:true};
}
