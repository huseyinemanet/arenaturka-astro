import test from 'node:test';
import assert from 'node:assert/strict';
import {articleShareLinks} from '../src/lib/article-share';
import {parseDocument} from 'htmlparser2';
import {findAll} from 'domutils';
import {astroRenderer} from './helpers/render-astro.mjs';

test('Share links encode Turkish titles, keep a canonical article URL and discard preview/comment state',()=>{
 const title='Türkçe & oyun? #haber "alıntı"';
 const links=articleShareLinks(title,'https://arenaturka.com/ornek-haber/yorumlar/sayfa/2?preview=1#yorumlar');
 assert.equal(links.length,5);
 const [x,facebook,whatsapp,telegram,mail]=links.map(l=>new URL(l.href));
 assert.equal(x.origin,'https://x.com');assert.equal(x.searchParams.get('text'),title);
 assert.equal(facebook.searchParams.get('u'),'https://arenaturka.com/ornek-haber');
 assert.equal(whatsapp.searchParams.get('text'),title+'\nhttps://arenaturka.com/ornek-haber');
 assert.equal(telegram.searchParams.get('url'),'https://arenaturka.com/ornek-haber');assert.equal(telegram.searchParams.get('text'),title);
 assert.equal(mail.protocol,'mailto:');assert.equal(mail.pathname,'');assert.equal(mail.searchParams.get('subject'),title);
 assert.ok(links.every(link=>!link.href.includes('preview')));
 assert.equal(new URL(articleShareLinks('Haber\r\nBcc: yok','https://arenaturka.com/haber')[4].href).searchParams.get('subject'),'Haber Bcc: yok');
});

test('Share controls render original Nucleo icons, names, focus tooltips and safe external links without a provider script',async()=>{
 const renderer=await astroRenderer();
 try{
  const html=await renderer.render('src/components/native/ArticleShare.astro',{title:'Haber <script> & alıntı',url:'https://arenaturka.com/haber'});
  const doc=parseDocument(html),links=findAll(n=>n.name==='a',doc.children);
  assert.equal(links.length,5);
  for(const link of links){
   assert.ok(link.attribs['aria-label']);assert.match(link.attribs.rel,/\bnofollow\b/);assert.match(link.attribs.rel,/\bnoopener\b/);assert.match(link.attribs.rel,/\bnoreferrer\b/);
   assert.equal(link.attribs['data-slot'],'button');
   assert.equal(link.attribs.target,link.attribs.href.startsWith('mailto:')?undefined:'_blank');
  }
  const icons=findAll(n=>n.name==='svg'&&!!n.attribs['data-nucleo'],doc.children);
  assert.deepEqual(icons.map(n=>n.attribs['data-nucleo']),['twitter','facebook','whatsapp','telegram','mail']);
  assert.equal(findAll(n=>n.attribs?.class==='article-share-tooltip',doc.children).length,5);
  assert.doesNotMatch(html,/<iframe\b|<astro-island\b/);
  const scripts=findAll(n=>n.name==='script',doc.children);assert.equal(scripts.length,1);assert.match(scripts[0].attribs.src,/\/src\/components\/native\/ArticleShare\.astro\?astro&type=script/);
 }finally{await renderer.close();}
});


test('Like uses shared outline control immediately before Edit with a private client state placeholder',async()=>{
 const renderer=await astroRenderer();try{
  const html=await renderer.render('src/components/native/ArticleShare.astro',{title:'Haber',url:'https://arenaturka.com/haber',postId:42,editHref:'/admin/duzenle/42'});
  const doc=parseDocument(html),buttons=findAll(n=>n.name==='button',doc.children);assert.equal(buttons.length,1);
  const button=buttons[0];assert.equal(button.attribs['data-slot'],'button');assert.equal(button.attribs['data-variant'],'outline');assert.equal(button.attribs['aria-pressed'],'false');assert.equal(button.attribs.disabled,'');
  assert.match(html,/data-nucleo="heart"/);assert(html.indexOf('data-post-like="42"')<html.indexOf('article-share-edit-item'));
  assert(!html.includes('csrf'));assert(!html.includes('arena_member'));
 }finally{await renderer.close();}
});
