import test from 'node:test';import assert from 'node:assert/strict';
import {normalizeContent} from '../src/lib/content.mjs';

test('article list formatting ignores HTML indentation and preserves item text breaks',()=>{
 const html='<ul>\n <li>İlk\n satır<ol>\n  <li>A</li>\n  <li>B</li>\n </ol></li>\n <li>Son<br>satır</li>\n</ul>';
 assert.equal(normalizeContent(html),'<ul><li>İlk\n satır<ol><li>A</li><li>B</li></ol></li><li>Son<br>satır</li></ul>');
});
test('Paragraphs replace blank lines while meaningful content and code remain intact',()=>{
 assert.equal(normalizeContent('Bir <strong>iki</strong><br><br>Üç<br><br>#Oyun',['Oyun']),'<p>Bir <strong>iki</strong></p><p>Üç</p>');
 assert.equal(normalizeContent('<pre>a\n\nb<br><br>c</pre><p>Son</p>'),'<pre>a\n\nb<br><br>c</pre><p>Son</p>');
 assert.equal(normalizeContent('<p>Örnek #Oyun</p>',['Oyun']),'<p>Örnek #Oyun</p>');
 assert.equal(normalizeContent('Bir<br><br>#Farklı',['Oyun']),'<p>Bir</p><p>#Farklı</p>');
 assert.equal(normalizeContent('a\n\nb'),'<p>a</p><p>b</p>');
 assert.equal(normalizeContent('<ul><li>#Oyun</li></ul>',['Oyun']),'<ul><li>#Oyun</li></ul>');
});

test('Imported card headings follow the article h1 without losing source appearance or contents',()=>{
 const html=normalizeContent('<aside><h3 class="tmdb-card__title">Başlık</h3><h4 class="visually-hidden">Oyuncular</h4><p>Açıklama</p></aside>');
 assert.match(html,/<h2 class="tmdb-card__title content-heading-original-3">Başlık<\/h2>/);
 assert.match(html,/<h3 class="visually-hidden content-heading-original-4">Oyuncular<\/h3>/);
 assert.match(html,/<p>Açıklama<\/p>/);
 assert.equal(normalizeContent('<h2>A</h2><h3>B</h3>'),'<h2>A</h2><h3>B</h3>');
 assert.equal(normalizeContent('<h2>A</h2><h5>B</h5>'),'<h2>A</h2><h3 class="content-heading-original-5">B</h3>');
});
