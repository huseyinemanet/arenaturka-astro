import {articleText,mentions,normalize} from './detection.mjs';

const aliases=['gta 6','gta vi','gta6','gtavi','grand theft auto 6','grand theft auto vi'];
const mentionsGame=text=>aliases.some(alias=>mentions(text,alias));
const comparison=/(?:^|\s)(?:vs|versus|karşılaştır\p{L}*|karsilastir\p{L}*|kıyas\p{L}*|kiyas\p{L}*|karş[ıi]|kars[ıi])(?=\s|$)/u;
const otherInstallment=/(?:^|\s)(?:gta|grand theft auto)\s*(?:[1-5789]\d*|[ivx]+|online|san andreas|vice city)(?=$|\s|')/u;

export function gta6Pilot(db){
 const runtime=db.prepare('SELECT * FROM game_runtime WHERE id=1').get();
 const waiting=!runtime||runtime.backfill_after<runtime.backfill_max||runtime.catalog_epoch!==runtime.applied_epoch||
  !!runtime.catalog_target_epoch||!!db.prepare(`SELECT 1 FROM game_match_state s JOIN posts p ON p.id=s.post_id
   WHERE p.status='published' AND s.status='pending' AND s.mode='auto' LIMIT 1`).get();
 if(waiting)return {status:'waiting',game:null,items:[]};
 const row=db.prepare('SELECT name,url,cover_id,metadata FROM games WHERE igdb_id=52189').get();
 if(!row)return {status:'missing-game',game:null,items:[]};
 const game={...row,metadata:JSON.parse(row.metadata)};
 const candidates=db.prepare(`SELECT p.id,p.title,p.slug,p.excerpt,p.content,s.reason,c.name category,
  (SELECT json_group_array(t.name) FROM post_tags pt JOIN tags t ON t.id=pt.tag_id WHERE pt.post_id=p.id) tags
  FROM posts p JOIN game_match_state s ON s.post_id=p.id JOIN categories c ON c.id=p.category_id
  WHERE p.status='published' AND s.mode='auto' AND s.status IN ('ambiguous','unmatched')
  AND (p.title LIKE '%gta%' OR p.title LIKE '%grand theft auto%')
  AND NOT EXISTS(SELECT 1 FROM post_games pg WHERE pg.post_id=p.id)
  ORDER BY p.created_at DESC,p.id DESC`).all();
 const items=[];
 for(const post of candidates){
  if(!mentionsGame(post.title))continue;
  const title=normalize(post.title);
  const remainder=title.replace(/(?:^|\s)(?:gta|grand theft auto)\s*(?:6|vi)(?=$|\s|')/gu,' ');
  if(comparison.test(title)||otherInstallment.test(remainder))continue;
  const lead=articleText(post.excerpt||post.content.slice(0,5000)).slice(0,500);
  const intro=mentionsGame(lead);
  const taxonomy=[post.category,...JSON.parse(post.tags)].some(value=>aliases.includes(normalize(value)));
  if(!intro&&!taxonomy)continue;
  const evidence=['Başlık',...(intro?['giriş']:[]),...(taxonomy?['kategori veya etiket']:[])].join(' · ');
  items.push({id:post.id,title:post.title,slug:post.slug,reason:post.reason,evidence});
 }
 return {status:'ready',game,items};
}
