import {authorPath,postPath} from './urls.mjs';
import {number} from './format.mjs';
import {escape} from './theme.mjs';
import {relativeTime,absoluteTime} from './relative-time.mjs';
import {renderCommentEmojis} from './comment-emojis.mjs';
import {renderEmptyState} from '../components/SharedEmpty.tsx';
import sanitizeHtml from 'sanitize-html';

export function profileTabs(route,counts={posts:0,comments:0}){
 const base=authorPath(route.author),comments=route.tab==='comments';
 return '<nav class="profile-tabs" aria-label="Profil bölümleri">'+[['Haberler ('+number(counts.posts)+')',base,!comments],['Yorumlar ('+number(counts.comments)+')',base+'/yorumlar',comments]].map(([label,href,active])=>'<a class="profile-tab'+(active?' selected':'')+'" href="'+escape(href)+'"'+(active?' aria-current="page"':'')+'>'+label+'</a>').join('')+'</nav>';
}
export function profileCommentPath(comment){
 const page=Math.ceil(comment.comment_rank/30);
 return postPath(comment)+(page>1?'/yorumlar/sayfa/'+page:'')+'#yorum-'+comment.id;
}
export function profileComments(comments){
 if(!comments.length)return renderEmptyState({className:'profile-comments-empty',icon:'chat',title:'Henüz yorum yok',description:'Bu üyenin henüz yayımlanmış bir yorumu yok.'});
 return '<div class="profile-comments">'+comments.map(c=>'<article class="profile-comment"><h2><a href="'+escape(profileCommentPath(c))+'">'+escape(c.post_title)+'</a></h2><time datetime="'+new Date(c.created_at*1000).toISOString()+'" title="'+escape(absoluteTime(c.created_at))+'" data-relative-time>'+escape(relativeTime(c.created_at))+'</time><div class="comment-content">'+renderCommentEmojis(sanitizeHtml(c.content))+'</div><a class="profile-comment-link" href="'+escape(profileCommentPath(c))+'">Yoruma git</a></article>').join('')+'</div>';
}
