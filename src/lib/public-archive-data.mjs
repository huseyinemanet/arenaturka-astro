import {siteSetting} from './site-settings.mjs';
import {memberLevels} from './member-groups.mjs';
import {all,one,cardSelect} from './db.mjs';
import {searchable} from './core.mjs';

/** @param {import('./render-models').PublicRoute} r
 * @returns {import('./render-models').PublicArchiveModel | null} */
export function loadPublicArchive(r){
 const limit=Number(siteSetting('archive_page_size'));
 if(r.kind==='author'){
  const profileCounts={
   posts:one("SELECT COUNT(*) n FROM posts WHERE author_id=? AND status='published'",r.author.id).n,
   comments:one("SELECT COUNT(*) n FROM comment_entries c JOIN posts p ON p.id=c.post_id WHERE c.author_id=? AND c.status='approved' AND p.status='published'",r.author.id).n
  };
  const total=r.tab==='comments'?profileCounts.comments:profileCounts.posts;
  if(r.page>1&&(r.page-1)*limit>=total)return null;
  const level=memberLevels([r.author.id]).get(r.author.id);
  if(r.tab==='comments'){
   // Rank matches the article's ascending created_at,id order, including account-linked guest replies.
   const comments=all(`SELECT c.id,c.content,c.created_at,p.title post_title,p.slug,
    (SELECT COUNT(*) FROM comment_entries x WHERE x.post_id=c.post_id AND x.status='approved' AND (x.created_at<c.created_at OR (x.created_at=c.created_at AND x.id<=c.id))) comment_rank
    FROM comment_entries c JOIN posts p ON p.id=c.post_id
    WHERE c.author_id=? AND c.status='approved' AND p.status='published'
    ORDER BY c.created_at DESC,c.id DESC LIMIT ? OFFSET ?`,r.author.id,limit,(r.page-1)*limit);
   return {route:r,limit,total,posts:[],comments,profileCounts,level};
  }
  const posts=all(cardSelect+" WHERE p.author_id=? AND p.status='published' ORDER BY p.created_at DESC,p.id DESC LIMIT ? OFFSET ?",r.author.id,limit,(r.page-1)*limit);
  return {route:r,limit,total,posts,profileCounts,level};
 }
 if(r.kind==='tag-directory'){
  const where=" WHERE (?='' OR t.normalized LIKE ? OR t.name LIKE ?) AND (?='' OR t.letter=?)",args=[r.q,'%'+r.q.toLocaleLowerCase('tr')+'%','%'+r.q+'%',r.letter,r.letter];
  const total=one('SELECT COUNT(*) n FROM tags t'+where,...args).n;
  if(r.page>1&&(r.page-1)*60>=total)return null;
  const tags=all("SELECT t.*,(SELECT COUNT(*) FROM post_tags pt JOIN posts p ON p.id=pt.post_id WHERE pt.tag_id=t.id AND p.status='published') count FROM tags t"+where+' ORDER BY t.normalized LIMIT 60 OFFSET ?',...args,(r.page-1)*60);
  return {route:r,limit:60,total,tags};
 }
 const tag=r.kind==='tag';
 let where=" WHERE p.status='published'";
 const args=[];
 if(tag){where+=" AND EXISTS(SELECT 1 FROM post_tags pt WHERE pt.post_id=p.id AND pt.tag_id=?)";args.push(r.tag.id);}
 else {
  if(r.category?.id){where+=' AND p.category_id=?';args.push(r.category.id);}
  if(r.categoryIds){where+=r.categoryIds.length?' AND p.category_id IN ('+r.categoryIds.map(()=>'?').join(',')+')':' AND 0';args.push(...r.categoryIds);}
  if(r.q){where+=" AND p.search_text LIKE ? ESCAPE '\\'";args.push('%'+searchable(r.q).replace(/[\\%_]/g,'\\$&')+'%');}
 }
 const total=one('SELECT COUNT(*) n FROM posts p'+where,...args).n;if(r.page>1&&(r.page-1)*limit>=total)return null;
 const posts=all(cardSelect+where+' ORDER BY p.created_at DESC,p.id DESC LIMIT ? OFFSET ?',...args,limit,(r.page-1)*limit);
 return {route:r,limit,total,posts};
}
