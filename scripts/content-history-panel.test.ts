import test from 'node:test';
import assert from 'node:assert/strict';
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {parseDocument} from 'htmlparser2';
import {findAll} from 'domutils';
import ContentHistoryPanel from '../src/components/ContentHistoryPanel';
test('history accordion retains stale-editor guard and confirmation; current revision cannot restore itself',()=>{
 const entry={actor:'Editor',operation:'Kaydedildi',time:'dün',absoluteTime:'Fixture',iso:'2026-10-31T12:00:00Z',title:'Fixture',slug:'fixture',status:'Taslak'};
 const html=renderToStaticMarkup(createElement(ContentHistoryPanel,{kind:'post',id:12,version:4,csrf:'fixture-csrf',entries:[{...entry,version:4},{...entry,version:3}]}));
 const document=parseDocument(html),forms=findAll(node=>node.type==='tag'&&node.name==='form',document.children);
 assert.equal(forms.length,1);assert.equal(forms[0].attribs.action,'/api/manage');assert.equal(forms[0].attribs['data-confirm-resource'],'Fixture');
 const inputs=Object.fromEntries(findAll(node=>node.type==='tag'&&node.name==='input',forms[0].children).map(node=>[node.attribs.name,node.attribs.value]));
 assert.deepEqual(inputs,{action:'restore-content-revision',csrf:'fixture-csrf',kind:'post',id:'12',version:'4',target_version:'3'});
 assert(html.includes('/admin/gecmis?tur=post&amp;id=12&amp;surum=3'));
});
