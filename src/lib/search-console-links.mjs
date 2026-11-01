import {one} from './db.mjs';
import {articleRoute} from './urls.mjs';
import {legacyPath} from './public-routes.mjs';
export function searchPageEditUrl(value){
 try{
  let url=new URL(value);
  if(!['http:','https:'].includes(url.protocol)||url.hostname!=='arenaturka.com'||url.port||url.username||url.password)return null;
  for(let i=0;i<2;i++){const target=legacyPath(url);if(!target)break;url=new URL(target,url);}
  const route=articleRoute(url.pathname);if(!route)return null;
  const post=one('SELECT id FROM posts WHERE slug=?',route.slug);
  return post?'/admin/duzenle/'+post.id:null;
 }catch{return null;}
}
