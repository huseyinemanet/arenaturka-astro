import test from 'node:test';import assert from 'node:assert/strict';
import {parseDocument} from 'htmlparser2';import {getOuterHTML,findAll,findOne} from 'domutils';import {annotateAdminFields} from '../src/lib/admin-field-markup.mjs';
test('Admin field annotation preserves values and native constraints, links help and is idempotent',()=>{
 const d=parseDocument('<form><label>Public<input required></label></form><div class="admin-surface"><form><label>Ad<input name="name" value="örnek" required maxlength="60"><span class="admin-field-help">Yardım</span></label><label for="fixed">Sayı</label><input id="fixed" type="number" min="0" required><input type="hidden" name="csrf" value="token"></form></div>');
 annotateAdminFields(d);const first=getOuterHTML(d);annotateAdminFields(d);assert.equal(getOuterHTML(d),first);
 const inputs=findAll(n=>n.name==='input',d.children);assert.equal(inputs[0].attribs.id,undefined);assert.equal(inputs[1].attribs.value,'örnek');assert.equal(inputs[1].attribs.maxlength,'60');assert.ok(inputs[1].attribs['aria-describedby']);assert.ok(inputs[1].attribs['aria-labelledby']);assert.equal(inputs[2].attribs.id,'fixed');assert.equal(inputs[3].attribs.value,'token');assert.equal(inputs[3].attribs.id,undefined);
 const markers=findAll(n=>n.attribs?.class==='admin-required',d.children);assert.equal(markers.length,2);assert.ok(markers.every(n=>n.attribs['aria-hidden']==='true'));
 const ids=findAll(n=>!!n.attribs?.id,d.children).map(n=>n.attribs.id);assert.equal(new Set(ids).size,ids.length);
 assert.ok(findOne(n=>n.name==='label'&&n.attribs.for===inputs[1].attribs.id,d.children,true));
});
