import {all,postSelect} from './db.mjs';
import {tagPath} from './urls.mjs';
import type {PostWithAuthor} from './db-types';

export type ArticleSidebar={
 topic?:{name:string;url:string;count:number};
 topics?:{heading:string;items:{name:string;url:string;count:number}[]};
 latestHeading?:string;
 heading:string;
 related:PostWithAuthor[];
 latest:PostWithAuthor[];
};
const broadTags=new Set(['pc','playstation','xbox','nintendo','mobil','oyun','oyunlar','oyun-haberleri','teknoloji','haber','haberler','dizi','film']);
const normalizedTitle=(value:string)=>value.normalize('NFKC').toLocaleLowerCase('tr').replace(/[^\p{L}\p{N}]+/gu,' ').trim();

/** Metadata-only ranking; hydrate bodies only for the eight displayed cards. */
export function loadArticleSidebar(post:PostWithAuthor):ArticleSidebar{
 const tags=all<{id:number;name:string;normalized:string;count:number}>(`SELECT t.id,t.name,t.normalized,
 (SELECT COUNT(*) FROM post_tags pt JOIN posts p ON p.id=pt.post_id WHERE pt.tag_id=t.id AND p.status='published' AND p.id!=?) count
 FROM tags t JOIN post_tags current ON current.tag_id=t.id WHERE current.post_id=?`,post.id,post.id);
 const specific=tags.filter(t=>!broadTags.has(t.normalized));
 const title=' '+normalizedTitle(post.title)+' ';
 const mentioned=specific.filter(t=>title.includes(' '+normalizedTitle(t.name)+' '));
 // Never choose an arbitrary tag when the headline names multiple subjects.
 const topic=mentioned.length===1?mentioned[0]:undefined;
 const usableTopic=topic&&topic.count>0?topic:undefined;
 const weights=tags.map(t=>({id:t.id,weight:broadTags.has(t.normalized)?1:10+1/(1+t.count)}));
 const weightSql=weights.length?'CASE candidate.tag_id '+weights.map(()=> 'WHEN ? THEN ?').join(' ')+' ELSE 0 END':'0';
 const ranked=all<{id:number;shared:number;primary_match:number;category_match:number}>(`SELECT p.id,
 COALESCE((SELECT SUM(${weightSql}) FROM post_tags candidate WHERE candidate.post_id=p.id),0) shared,
 EXISTS(SELECT 1 FROM post_tags pt WHERE pt.post_id=p.id AND pt.tag_id=?) primary_match,
 (p.category_id=?) category_match
 FROM posts p WHERE p.status='published' AND p.id!=?
 ORDER BY primary_match DESC,shared DESC,category_match DESC,p.created_at DESC,p.id DESC LIMIT 3`,
 ...weights.flatMap(t=>[t.id,t.weight]),usableTopic?.id??-1,post.category_id,post.id);
 const hydrate=(ids:number[])=>{
  if(!ids.length)return [];
  const rows=all<PostWithAuthor>(postSelect+` WHERE p.status='published' AND p.id IN (${ids.map(()=>'?').join(',')})`,...ids);
  return ids.flatMap(id=>{const row=rows.find(p=>p.id===id);return row?[row]:[];});
 };
 const related=hydrate(ranked.map(p=>p.id));
 const excluded=[post.id,...related.map(p=>p.id)];
 const latest=all<PostWithAuthor>(postSelect+` WHERE p.status='published' AND p.id NOT IN (${excluded.map(()=>'?').join(',')}) ORDER BY p.created_at DESC,p.id DESC LIMIT 5`,...excluded);
 const allTopic=usableTopic&&ranked.length>0&&ranked.every(p=>p.primary_match);
 const allShared=ranked.length>0&&ranked.every(p=>p.shared>0);
 const allCategory=ranked.length>0&&ranked.every(p=>p.category_match);
 return {topic:usableTopic?{name:usableTopic.name.replace(/^#+/,''),url:tagPath(usableTopic),count:usableTopic.count+Number(post.status==='published')}:undefined,
 heading:allTopic?`${usableTopic.name.replace(/^#+/,'')} gündemi`:allShared?'İlgili gelişmeler':allCategory?`${post.category} gündemi`:'Keşfetmeye devam et',related,latest};
}

/** Shared discovery for home, tag archives and author profiles. */
export function loadListingSidebar(context:{tagId?:number;authorId?:number;excludeIds?:number[]}={}):ArticleSidebar{
 const args:number[]=[];
 const scope=context.tagId!==undefined
  ?(args.push(context.tagId,context.tagId)," AND t.id!=? AND EXISTS(SELECT 1 FROM post_tags source WHERE source.post_id=p.id AND source.tag_id=?)")
  :context.authorId!==undefined?(args.push(context.authorId)," AND p.author_id=?"):'';
 const topics=all<{name:string;normalized:string;count:number}>(`SELECT t.name,t.normalized,COUNT(DISTINCT p.id) count,MAX(p.created_at) latest
 FROM tags t JOIN post_tags pt ON pt.tag_id=t.id JOIN posts p ON p.id=pt.post_id
 WHERE p.status='published'${scope} GROUP BY t.id ORDER BY count DESC,latest DESC,t.normalized LIMIT 6`,...args);
 const excluded=context.excludeIds||[];
 const latestArgs:number[]=[];
 let latestWhere=" WHERE p.status='published'";
 if(context.tagId!==undefined){latestWhere+=' AND NOT EXISTS(SELECT 1 FROM post_tags pt WHERE pt.post_id=p.id AND pt.tag_id=?)';latestArgs.push(context.tagId);}
 if(context.authorId!==undefined){latestWhere+=' AND p.author_id!=?';latestArgs.push(context.authorId);}
 if(excluded.length){latestWhere+=` AND p.id NOT IN (${excluded.map(()=>'?').join(',')})`;latestArgs.push(...excluded);}
 const latest=all<PostWithAuthor>(postSelect+latestWhere+' ORDER BY p.created_at DESC,p.id DESC LIMIT 5',...latestArgs);
 return {heading:'',related:[],latest,latestHeading:context.tagId!==undefined||context.authorId!==undefined?'Diğer haberler':'Gözden kaçırma',
 topics:{heading:context.tagId!==undefined?'İlgili etiketler':context.authorId!==undefined?'Yazarın konuları':'Konuları keşfet',items:topics.map(t=>({name:t.name.replace(/^#+/,''),url:tagPath(t),count:t.count}))}};
}
