import {normalize} from './detection.mjs';
export function atomic(db,fn){db.exec('BEGIN IMMEDIATE');try{const result=fn();db.exec('COMMIT');return result;}catch(error){db.exec('ROLLBACK');throw error;}}
export function bumpCatalog(db,now=Date.now()){
 const r=db.prepare('SELECT catalog_changed_at FROM game_runtime WHERE id=1').get();
 const start=r.catalog_changed_at||now;
 db.prepare('UPDATE game_runtime SET catalog_epoch=catalog_epoch+1,catalog_changed_at=?,catalog_due_at=? WHERE id=1').run(start,Math.min(now+30000,start+120000));
}
const excludedGameKey=id=>'game_catalog_excluded:'+id;
export const isCatalogGameExcluded=(db,id)=>!!db.prepare('SELECT 1 FROM settings WHERE key=?').get(excludedGameKey(id));
export function allowCatalogGame(db,id){
 db.prepare('DELETE FROM settings WHERE key=?').run(excludedGameKey(id));
}
export function removeCatalogGame(db,id,igdbId,now=Date.now()){
 if(igdbId>0)db.prepare("INSERT OR IGNORE INTO settings(key,value) VALUES(?,'1')").run(excludedGameKey(igdbId));
 db.prepare(`UPDATE game_match_state SET mode=CASE WHEN mode='manual' THEN 'auto' ELSE mode END,
  status=CASE WHEN mode='hidden' THEN 'hidden' ELSE 'pending' END, reason='',generation=generation+1,
  control_version=control_version+1,next_at=0
  WHERE post_id IN (SELECT post_id FROM post_games WHERE game_id=?)`).run(id);
 db.prepare('DELETE FROM post_games WHERE game_id=?').run(id);
 db.prepare("UPDATE game_candidates SET game_id=NULL,status='context_rejected',error='',exact_search=0,next_at=? WHERE game_id=?").run(now+7*86400000,id);
 db.prepare('DELETE FROM settings WHERE key IN (?,?,?,?)').run('game_profile:'+id,'game_tr:'+id,'game_price:'+id,'game_time_to_beat:'+id);
 db.prepare('DELETE FROM games WHERE id=? AND igdb_id=?').run(id,igdbId);
 bumpCatalog(db,now);
}
export function putGame(db,game,now=Date.now()){
 if(!Number.isSafeInteger(game.id)||game.id<=0)throw new Error('Invalid IGDB identity');
 const existing=db.prepare('SELECT id,name,metadata FROM games WHERE igdb_id=?').get(game.id);
 db.prepare(`INSERT INTO games(igdb_id,name,url,cover_id,metadata,updated_at,next_at) VALUES(?,?,?,?,?,?,?) ON CONFLICT(igdb_id) DO UPDATE SET name=excluded.name,url=excluded.url,cover_id=excluded.cover_id,metadata=excluded.metadata,updated_at=excluded.updated_at,next_at=excluded.next_at`).run(game.id,game.name,game.url,game.coverId||'',JSON.stringify(game.metadata||{}),now,now+7*86400000);
 const id=db.prepare('SELECT id FROM games WHERE igdb_id=?').get(game.id).id;
 const before=db.prepare("SELECT normalized FROM game_aliases WHERE game_id=? AND source='igdb' ORDER BY normalized").all(id).map(r=>r.normalized).join('|');
 db.prepare("DELETE FROM game_aliases WHERE game_id=? AND source='igdb'").run(id);
 for(const name of [game.name,...(game.aliases||[])])if(normalize(name))db.prepare("INSERT OR IGNORE INTO game_aliases VALUES(?,?,?,'igdb','',?)").run(id,name,normalize(name),now);
 const after=db.prepare("SELECT normalized FROM game_aliases WHERE game_id=? AND source='igdb' ORDER BY normalized").all(id).map(r=>r.normalized).join('|');
 const identity=m=>JSON.stringify([m.type||'',m.parentId||null,[...(m.parentAliases||[])].map(normalize).sort(),m.relatedIdentities||[],m.versionParent||null]);
 if(!existing||before!==after||identity(JSON.parse(existing.metadata))!==identity(game.metadata||{})){
  bumpCatalog(db,now);
  if(!existing&&after&&after.length<=4096){
   db.prepare('INSERT OR REPLACE INTO game_catalog_additions SELECT catalog_epoch,? FROM game_runtime WHERE id=1').run(JSON.stringify(after.split('|')));
  }
 }
 return id;
}
export function addVerifiedAlias(db,gameId,name,actor,now=Date.now()){
 if(!db.prepare('SELECT 1 FROM games WHERE id=?').get(gameId))throw Object.assign(new Error('Oyun bulunamadı'),{status:400});
 const n=normalize(name);if(n.length<2||name.length>120||!actor)throw Object.assign(new Error('Geçersiz alias'),{status:400});
 const existed=db.prepare("SELECT 1 FROM game_aliases WHERE game_id=? AND normalized=?").get(gameId,n);
 db.prepare("INSERT INTO game_aliases VALUES(?,?,?,'local_verified',?,?) ON CONFLICT(game_id,normalized,source) DO UPDATE SET name=excluded.name,actor=excluded.actor,verified_at=excluded.verified_at").run(gameId,name.trim(),n,actor,now);if(!existed)bumpCatalog(db,now);
}
export function loadArticle(db,id){const row=db.prepare("SELECT p.*,c.name category,v.version FROM posts p JOIN categories c ON c.id=p.category_id JOIN content_versions v ON v.kind='post' AND v.entity_id=p.id WHERE p.id=?").get(id);return row?{...row,tags:db.prepare('SELECT t.name FROM tags t JOIN post_tags pt ON pt.tag_id=t.id WHERE pt.post_id=?').all(id).map(t=>t.name)}:null;}
export function primaryGame(db,id,{preview=false}={}){
 if(!preview&&db.prepare("SELECT value FROM settings WHERE key='game_cards_visible'").get()?.value!=='1')return null;
 const row=db.prepare(`SELECT g.* FROM post_games pg JOIN games g ON g.id=pg.game_id JOIN game_match_state s ON s.post_id=pg.post_id JOIN posts p ON p.id=pg.post_id JOIN content_versions v ON v.kind='post' AND v.entity_id=p.id WHERE pg.post_id=? AND s.mode<>'hidden' AND (? OR p.status='published') AND (s.mode='manual' OR (pg.content_version=v.version AND pg.generation=s.generation AND s.status='matched'))`).get(id,Number(preview));
 return row?{...row,metadata:JSON.parse(row.metadata),content:gameContent(db,row.id,id)}:null;
}
// Count only current public assignments, with the same visibility rules as the card.
export function gameContent(db,gameId,excludePostId=0){
 const from=`FROM post_games pg JOIN posts p ON p.id=pg.post_id JOIN game_match_state s ON s.post_id=p.id JOIN content_versions v ON v.kind='post' AND v.entity_id=p.id WHERE pg.game_id=? AND p.id<>? AND p.status='published' AND s.mode<>'hidden' AND (s.mode='manual' OR (pg.content_version=v.version AND pg.generation=s.generation AND s.status='matched'))`;
 return {count:db.prepare(`SELECT COUNT(*) n ${from}`).get(gameId,excludePostId).n,latest:db.prepare(`SELECT p.title,p.slug ${from} ORDER BY p.created_at DESC,p.id DESC LIMIT 3`).all(gameId,excludePostId)};
}
export function editAssignment(db,{postId,contentVersion,controlVersion,mode,gameId}){
 const article=loadArticle(db,postId),state=db.prepare('SELECT * FROM game_match_state WHERE post_id=?').get(postId);
 if(!article||article.version!==contentVersion||(state?.control_version||1)!==controlVersion)throw Object.assign(new Error('Kayıt değişti. Sayfayı yenileyip yeniden dene.'),{status:409});
 if(!['auto','manual','hidden'].includes(mode)||mode==='manual'&&!db.prepare('SELECT id FROM games WHERE id=?').get(gameId))throw Object.assign(new Error('Geçersiz oyun seçimi'),{status:400});
 db.prepare('INSERT OR IGNORE INTO game_match_state(post_id) VALUES(?)').run(postId);
 db.prepare("UPDATE game_match_state SET mode=?,control_version=control_version+1,generation=generation+1,status='pending',priority=1,next_at=0,manual_corrections=manual_corrections+1 WHERE post_id=?").run(mode,postId);
 db.prepare('DELETE FROM post_games WHERE post_id=?').run(postId);
 if(mode==='manual')db.prepare("INSERT INTO post_games VALUES(?,?,'manual',?,(SELECT generation FROM game_match_state WHERE post_id=?))").run(postId,gameId,contentVersion,postId);
}
export function gameStats(db){return {
 scanned:db.prepare('SELECT COUNT(*) n FROM game_match_state WHERE scanned_at>0').get().n,
 states:db.prepare('SELECT status,COUNT(*) n FROM game_match_state GROUP BY status').all(),
 manual:db.prepare('SELECT COALESCE(SUM(manual_corrections),0) n FROM game_match_state').get().n,
 failed:db.prepare("SELECT COUNT(*) n FROM background_jobs WHERE operation='game-cycle' AND status='failed'").get().n,
 api:db.prepare('SELECT * FROM game_api_usage ORDER BY day DESC LIMIT 30').all(),runtime:db.prepare('SELECT * FROM game_runtime WHERE id=1').get(),
 candidates:db.prepare('SELECT status,COUNT(*) n FROM game_candidates GROUP BY status').all()
};}
