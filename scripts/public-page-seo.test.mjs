import test from 'node:test';
import assert from 'node:assert/strict';
import {infoPageDescription,archivePageMetadata,withColumnHeaderScopes} from '../src/lib/public-page-seo.mjs';

test('info metadata uses meaningful content, decodes entities and excludes policy dates',()=>{
 const item={title:'Gizlilik',content:'<p class="policy-date">Güncelleme: 7 Aralık 2026</p><h1>Gizlilik</h1><p>ArenaTurka verilerinizin nasıl işlendiğini &amp; tercihlerinizi bu sayfada açıklar.</p>'};
 assert.equal(infoPageDescription(item),'ArenaTurka verilerinizin nasıl işlendiğini & tercihlerinizi bu sayfada açıklar.');
 assert.match(item.content,/policy-date/);
 assert.equal(infoPageDescription({title:'Yardım',content:''}),'Yardım: ArenaTurka hakkında bilgiler ve açıklamalar.');
});
test('section and category metadata differ while pagination retains its identity',()=>{
 const section=archivePageMetadata({base:'/bolum/otomobil',page:1},'Otomobil Haberleri');
 const category=archivePageMetadata({base:'/kategori/otomobil-haberleri',page:1},'Otomobil Haberleri');
 assert.notEqual(section.title,category.title);assert.notEqual(section.description,category.description);
 const page=archivePageMetadata({base:'/haberler',page:2},'Haberler');
 assert.match(page.title,/Sayfa 2/);assert.match(page.description,/Sayfa 2/);
});
test('column scopes preserve exact surrounding HTML and explicit row or column scopes',()=>{
 const html='<table><thead><tr><th style="width:24%">Ad</th><th scope="col">Amaç</th></tr></thead><tbody><tr><th scope="row">Oturum</th><td>Giriş</td></tr></tbody></table>';
 const output=withColumnHeaderScopes(html);
 assert.equal(output,html.replace('<th style=','<th scope="col" style='));
 assert.equal(withColumnHeaderScopes(output),output);
 assert.equal(withColumnHeaderScopes('<p>Tablo yok.</p>'),'<p>Tablo yok.</p>');
});
test('archive metadata prefers actual editorial descriptions and preserves pagination after truncation',()=>{
 const description='Donanım dünyasından işlemci, ekran kartı ve bilgisayar bileşenleri hakkında haberler. '+ 'Teknoloji gelişmeleri. '.repeat(20);
 const metadata=archivePageMetadata({kind:'archive',base:'/kategori/donanim',page:2,category:{description:'<p>'+description+'</p>'}},'Donanım');
 assert(metadata.description.startsWith('Donanım dünyasından işlemci'));
 assert(metadata.description.endsWith(' Sayfa 2.'));assert(Array.from(metadata.description).length<=155);
 assert(!metadata.description.includes('<p>'));
 const tag=archivePageMetadata({kind:'tag',base:'/konu-etiketleri/rehber',page:1,tag:{}},'#Rehber');
 assert.match(tag.description,/#Rehber etiketli/);
 const author={display_name:'Ece'};
 assert.notEqual(archivePageMetadata({kind:'author',page:1,author,tab:'posts'},'Ece · Profili').description,archivePageMetadata({kind:'author',page:1,author,tab:'comments'},'Ece · Profili').description);
});
