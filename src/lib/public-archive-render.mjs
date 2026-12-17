import {topicLabel} from './topic-label.mjs';
import {renderEmptyState} from '../components/SharedEmpty.tsx';
import {renderAuthorEmpty} from '../components/AuthorEmpty.tsx';
import {profileTabs,profileComments} from './profile-view.mjs';
import {pagination} from './pagination.mjs';
import {number} from './format.mjs';
import {categoryPath,tagDirectoryPath,tagPath} from './urls.mjs';
import {nativePage,avatarURL,escape,memberBadge} from './theme.mjs';

/** @param {import('./render-models').PublicArchiveModel} model
 * @returns {import('./render-models').ArchiveRenderResult} */
export function renderPublicArchive(model){
 const {route:r,limit,total}=model;
 if(r.kind==='author'){
  const {posts,level,profileCounts}=model;
  const title=r.author.display_name+' · Profili';
  const prefix='<div class="author-profile"><img class="member-avatar" src="'+avatarURL(r.author.id)+'" alt="" width="72" height="72"/><div><p class="author-profile-name">'+escape(r.author.display_name)+'</p>'+memberBadge(level)+'</div></div>';
  return {title,total,html:nativePage('home',posts,{title,prefix:prefix+profileTabs(r,profileCounts),...(r.tab==='comments'?{content:profileComments(model.comments||[])}:!total?{content:renderAuthorEmpty()}:{}),pagination:pagination(r,total,limit)})};
 }
 if(r.kind==='tag-directory'){
  const {tags}=model;
  const content='<form class="native-archive-controls" action="/konu-etiketleri" data-clean-tags><input name="etiket" type="search" autocomplete="off" value="'+escape(r.q)+'" placeholder="Etiket ara..." aria-label="Etiket ara"/><button>Ara</button></form><nav class="native-tag-alphabet" aria-label="Harfe göre etiketler"><a href="/konu-etiketleri">Tümü</a>'+Array.from('abcçdefgğhıijklmnoöpqrsştuüvwxyz0123456789').map(c=>'<a href="'+tagDirectoryPath('',c)+'">'+escape(c.toLocaleUpperCase('tr'))+'</a>').join('')+'</nav><p class="native-result-count">'+number(total)+' etiket</p><div class="native-tag-grid">'+tags.map(t=>'<a href="'+tagPath(t)+'"><strong>#'+escape(topicLabel(t.name))+'</strong><small>'+number(t.count)+' haber</small></a>').join('')+'</div>'+(!total?renderEmptyState({icon:'search',title:'Etiket bulunamadı',description:r.q||r.letter?'Başka bir arama veya harf dene.':'Etiketler eklendiğinde burada görünecek.',href:r.q||r.letter?'/konu-etiketleri':undefined}):'');
  return {title:'Haber Etiketleri'+(r.q?' · '+r.q:r.letter?' · '+r.letter.toLocaleUpperCase('tr'):''),html:nativePage('home',[],{title:'Haber Etiketleri',content,pagination:pagination(r,total,60)}),total};
 }
 const {posts}=model,tag=r.kind==='tag';
 const title=tag?'#'+topicLabel(r.tag.name):r.title;
 const prefix=(tag?'<p><a href="/konu-etiketleri">Tüm etiketler</a></p>'+(r.tag.description?'<p>'+escape(r.tag.description)+'</p>':''):'<form action="/arsiv" data-clean-archive class="native-archive-controls"><input name="q" autocomplete="off" value="'+escape(r.category||r.base.startsWith('/arama')?r.q:'')+'" placeholder="Arama yap..." aria-label="Arama sözcüğü"/><select name="kategori" aria-label="Kategori"><option value="0">Tüm kategoriler</option>'+r.categories.map(c=>'<option value="'+c.id+'" data-path="'+categoryPath(c)+'"'+(r.category?.id===c.id?' selected':'')+'>'+escape(c.name)+'</option>').join('')+'</select><button>Ara</button></form>')+'<p class="native-result-count">'+number(total)+' haber</p>';
 return {title,html:nativePage('home',posts,{title,prefix,...(!total?{content:renderEmptyState({icon:r.q?'search':'file',title:r.q?'Sonuç bulunamadı':'Henüz haber yok',description:r.q?'Aramanı değiştirerek tekrar dene.':'Bu alandaki haberler yayımlandığında burada görünecek.',href:r.q?'/haberler':undefined,action:'Tüm haberleri gör'})}:{}),pagination:pagination(r,total,limit)}),total};
}
