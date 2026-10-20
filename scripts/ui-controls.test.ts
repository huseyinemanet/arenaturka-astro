import test from 'node:test';
import assert from 'node:assert/strict';
import {parseDocument} from 'htmlparser2';
import {findOne,textContent} from 'domutils';
import {enhanceControls} from '../src/lib/ui-controls';
const find=(doc,tag)=>findOne(n=>n.name===tag,doc.children,true);
test('Registry adapter preserves form payload, validation and JS hooks',()=>{
 const html='<form action="/yorum-gonder" method="post" data-hook="test"><input type="hidden" name="token" value="A&amp;B"><label>Ad<input name="name" minlength="2" required autocomplete="nickname" value="İzmir &amp; İstanbul"></label><textarea name="comment" maxlength="5000">İçerik &lt;örnek&gt;</textarea><button type="submit" disabled>Gönder <svg viewBox="0 0 24 24"><path d="M0 1L2 3"></path></svg></button></form>';
 const out=enhanceControls(html),doc=parseDocument(out);
 assert.match(out,/data-slot="input"/);assert.match(out,/data-slot="textarea"/);assert.match(out,/data-slot="button"/);
 const inputs=findOne(n=>n.name==='input'&&n.attribs.name==='name',doc.children,true);
 assert.equal(inputs.attribs.value,'İzmir & İstanbul');assert.equal(inputs.attribs.required,'');assert.equal(inputs.attribs.minlength,'2');
 assert.equal(findOne(n=>n.name==='input'&&n.attribs.name==='token',doc.children,true).attribs.value,'A&B');
 assert.equal(textContent(find(doc,'textarea')),'İçerik <örnek>');assert.equal(find(doc,'button').attribs.disabled,'');
 assert.match(out,/data-hook="test"/);assert.match(out,/d="M0 1L2 3"/);
 assert.equal(enhanceControls(out),out);
});
test('Native select keeps selected options and the names used by filtering',()=>{
 const html=enhanceControls('<form><select name="kategori" aria-label="Kategori"><option value="0">Tümü</option><option selected value="35" data-path="/kategori/oyun">Oyun</option></select></form>');
 const doc=parseDocument(html),select=find(doc,'select');assert.equal(select.attribs.name,'kategori');
 assert.ok(select.parent&&'attribs' in select.parent);assert.equal(select.parent.attribs['data-slot'],'native-select-wrapper');assert.match(html,/selected/);assert.match(html,/data-path="\/kategori\/oyun"/);
 assert.equal(enhanceControls(html),html);
});
test('Hidden editor payloads stay hidden and script/prose text does not change',()=>{
 const html='<textarea hidden id="content-field">&lt;p&gt;İçerik&lt;/p&gt;</textarea><script>if(a<2) window.x="A&B";</script><p><a href="/a?x=1&amp;y=2">Bir &amp; iki</a></p>';
 const out=enhanceControls(html);assert.equal(out,html);
});
test('Header search uses an icon button and load-more uses the requested reference states',()=>{
 const search=enhanceControls('<form class="inline-search dark"><input type="search"><button aria-label="Ara">Ara</button></form>');
 assert.match(search,/data-variant="ghost"/);assert.match(search,/data-size="icon"/);
 const more=enhanceControls('<div class="arena-load-more" data-variant="tablet" data-page="1" role="button" tabindex="0">Daha fazla</div>');
 assert.match(more,/data-slot="button"/);assert.match(more,/data-variant="tablet"/);assert.match(more,/data-page="1"/);assert.match(more,/active:bg-\[#fafafa\]/);assert.match(more,/focus-visible:outline-\[#0066ff\]/);
});
test('Management controls preserve native toggles and use registry sizes without changing the site shell',()=>{
 const out=enhanceControls('<body class="arena-management"><form class="search-field"><input name="header"><select name="header-select"><option>A</option></select></form><div class="admin-surface"><form><input type="hidden" name="csrf" value="proof"><label><input type="checkbox" name="confirm" value="yes" required checked>Onay</label><input type="radio" name="kind" value="a" disabled><input type="color" name="color" value="#64748b"><button class="button secondary small-button" type="submit" disabled>Kaydet</button><select name="status"><option value="draft" selected>Taslak</option></select><textarea name="description" rows="4">Metin</textarea></form></div></body>');
 const doc=parseDocument(out);
 const byName=name=>findOne(n=>n.attribs?.name===name,doc.children,true);
 const checkbox=byName('confirm');assert.equal(checkbox.attribs.required,'');assert.equal(checkbox.attribs.checked,'');assert.equal(checkbox.attribs['data-slot'],undefined);assert.equal(checkbox.attribs.value,'yes');
 assert.ok(checkbox.parent&&'attribs' in checkbox.parent);assert.match(checkbox.parent.attribs.class,/flex-row/);assert.doesNotMatch(checkbox.parent.attribs.class,/flex-col/);
 assert.equal(byName('kind').attribs.disabled,'');assert.equal(byName('kind').attribs['data-slot'],undefined);
 assert.equal(byName('csrf').attribs.value,'proof');assert.equal(byName('csrf').attribs['data-slot'],undefined);
 assert.match(byName('color').attribs.class,/w-16/);assert.equal(byName('color').attribs.value,'#64748b');
 const button=find(doc,'button');assert.equal(button.attribs['data-size'],'sm');assert.equal(button.attribs['data-variant'],'outline');assert.equal(button.attribs.disabled,'');
 const statusParent=byName('status').parent,headerParent=byName('header-select').parent;assert.ok(statusParent&&'attribs' in statusParent);assert.ok(headerParent&&'attribs' in headerParent);assert.match(statusParent.attribs.class,/w-full/);assert.match(headerParent.attribs.class,/w-fit/);
 assert.doesNotMatch(byName('header').attribs.class,/pl-9/);
 assert.equal(byName('description').attribs.rows,'4');assert.equal(textContent(byName('description')),'Metin');
 assert.equal(enhanceControls(out),out);
});
test('File inputs share picker-button sizing across public and management forms',()=>{
 const upload='<label>Görseller<input type="file" name="file" accept="image/png,image/jpeg" multiple required aria-describedby="upload-help"></label><p id="upload-help">En fazla 15 MB</p>';
 const out=enhanceControls('<body class="arena-management"><div class="admin-surface"><form enctype="multipart/form-data">'+upload+'</form></div><form>'+upload.replaceAll('upload-help','public-help')+'</form></body>');
 const doc=parseDocument(out),file=findOne(n=>n.name==='input'&&n.attribs['data-admin-field']!==undefined,doc.children,true);
 assert.equal(file.attribs.name,'file');assert.equal(file.attribs.multiple,'');assert.equal(file.attribs.required,'');assert.equal(file.attribs.accept,'image/png,image/jpeg');assert.equal(file.attribs['aria-describedby'],'upload-help');
 assert.match(file.attribs.class,/file:h-\[calc\(var\(--control-height/);assert.match(file.attribs.class,/file:border-r/);
 const publicFile=findOne(n=>n.name==='input'&&n.attribs['data-admin-field']===undefined,doc.children,true);assert.equal(publicFile.attribs.class,file.attribs.class);
 assert.equal(enhanceControls(out),out);
});
