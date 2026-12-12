import {test} from 'node:test';
import assert from 'node:assert/strict';
import {parseDocument} from 'htmlparser2';
import {findAll, textContent} from 'domutils';
import {highlightArticleCode, renderArticleCode} from '../src/lib/article-code';

test('auto detects PowerShell and JavaScript without changing copied text', () => {
 for (const [text, language] of [
  ['& "C:\\OyunAraclari\\Larp\\bin\\larp.exe" nv-profile --mb 2048', 'powershell'],
  ['Get-FileHash -Algorithm SHA256 "C:\\Downloads\\a.zip"', 'powershell'],
  ['const greeting = (name) => { console.log(`Hello ${name}`); };', 'javascript'],
 ]) {
  const result = highlightArticleCode(text);
  assert.equal(result.language, language);
  assert.match(result.html, /hljs-/);
  assert.equal(textContent(parseDocument(result.html)), text);
 }
});
test('long Turkish instructions remain readable text and copy preserves every character', () => {
 const prompt = 'Önce ArenaTurka rehberini oku ve kurulum boyunca kaynak olarak kullan. Bilgisayarımdaki dosyaları kontrol ederek uygun paketi seçmeni istiyorum.\n\nBu uzun açıklamayı dikkatlice oku ve mevcut kayıt dosyalarımı silmeden kurulumu tamamla. Gereken izinleri bana açıkça anlat.\nhttps://arenaturka.com/gta-6-pc-nasil-oynanir\n'.repeat(3);
 const html = renderArticleCode(`<pre><code>${prompt}</code></pre>`);
 assert.match(html, /Promptu kopyala/);
 assert.match(html, /data-language="plaintext"/);
 const code = findAll(node => node.name === 'code', parseDocument(html).children)[0];
 assert.equal(textContent(code), prompt);
 assert.equal(renderArticleCode(html), html);
});
test('escaped markup cannot become executable; explicit language and non-code content survive', () => {
 const html = renderArticleCode('<p>Before</p><pre><code class="language-html">&lt;script&gt;alert(1)&lt;/script&gt;</code></pre><p>After</p>');
 assert.equal(findAll(node => node.name === 'script', parseDocument(html).children).length, 0);
 assert.match(html, /Before/); assert.match(html, /After/);
 assert.equal(highlightArticleCode('const x = 1', 'text').language, 'plaintext');
 assert.equal(highlightArticleCode('x'.repeat(20_001)).language, 'plaintext');
});
