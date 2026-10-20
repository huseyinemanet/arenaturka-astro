import assert from 'node:assert/strict';
import {writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
const [origin,output]=process.argv.slice(2);
const base=new URL(origin);
assert(['127.0.0.1','localhost','[::1]'].includes(base.hostname),'Only run against an isolated loopback fixture server');
const admin='arena_admin=fixture-admin-token',member='arena_member='+ 'm'.repeat(64);
const cases=[
 ['home','/',200],['article','/fixture-1',200],['comments','/fixture-1/yorumlar/sayfa/2',200],
 ['archive','/haberler',200],['archive-page','/haberler/sayfa/2',200],['category','/kategori/oyun',200],
 ['author','/profil/fixture',200],['tag','/konu-etiketleri/oyun',200],['search','/arama/oyun',200],
 ['info','/hakkimizda',200],['login','/giris',200],['missing','/missing-fixture',404],['draft','/fixture-75',404],
 ['admin-list','/admin/haberler?durum=draft&q=Ornek',200,admin],
 ['legacy-admin','/admin/yazilar?durum=draft&q=Ornek',301,admin,'/admin/haberler?durum=draft&q=Ornek'],
 ['anonymous-admin','/admin/haberler',303,'','/admin/giris'],
 ['member-article','/fixture-1',200,member],['member-login','/giris',200,member],
 ['admin-preview','/fixture-75?preview=1',200,admin],['admin-settings','/admin/ayarlar/genel',200,admin],
];
const rows=[];
for(const [name,path,status,cookie='',location] of cases){
 const response=await fetch(new URL(path,base),{redirect:'manual',headers:cookie?{cookie}:{}});
 const html=await response.text();assert.equal(response.status,status,name);
 if(location)assert.equal(response.headers.get('location'),location,name);
 if(status===200&&cookie)assert.equal(response.headers.get('cache-control'),'private, no-store',name);
 if(name==='admin-list')assert.match(html,/\/admin\/haberler/);
 if(name==='member-article')assert.match(html,/Örnek Üye/);
 const normalized=html.replace(/(name="token" value=")[^"]+/g,'$1SIGNED_TOKEN').replace(/\/_astro\/([^"\s<>]+)/g, '/_astro/ASSET').replace(/(<astro-island\b[^>]*\buid=")[^"]+/g,'$1BUILD_UID');
 rows.push({name,path,status:response.status,location:response.headers.get('location'),cache:response.headers.get('cache-control'),robots:response.headers.get('x-robots-tag'),title:html.match(/<title>(.*?)<\/title>/s)?.[1],htmlSha256:createHash('sha256').update(normalized).digest('hex')});
}
if(output)await writeFile(output,JSON.stringify(rows,null,2)+'\n');
console.log(`${rows.length} isolated route/state checks passed`);
