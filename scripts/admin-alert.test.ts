import test from 'node:test';
import assert from 'node:assert/strict';
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {parseDocument} from 'htmlparser2';
import {findOne,textContent} from 'domutils';
import AdminAlert from '../src/components/AdminAlert';

test('Admin notices preserve semantic urgency and render message text safely',()=>{
 for(const tone of ['info','success','error','loading'] as const){
  const html=renderToStaticMarkup(createElement(AdminAlert,{tone,message:'<örnek> & metin',title:'Bildirim'}));
  const doc=parseDocument(html),alert=findOne(n=>n.attribs?.['data-slot']==='alert',doc.children,true)!;
  assert.equal(alert.attribs.role,tone==='error'?'alert':'status');
  assert.equal(alert.attribs['data-tone'],tone);
  const description=findOne(n=>n.attribs?.['data-slot']==='alert-description',doc.children,true)!;
  assert.equal(textContent(description),'<örnek> & metin');
  assert.doesNotMatch(html,/<örnek>/);
  assert.equal(findOne(n=>n.name==='svg',doc.children,true)!.attribs['aria-hidden'],'true');
 }
});
test('Editor notices stay hidden and programmatically focusable until validation reveals them',()=>{
 const doc=parseDocument(renderToStaticMarkup(createElement(AdminAlert,{id:'editor-error',tone:'error',hidden:true,tabIndex:-1})));
 const alert=findOne(n=>n.attribs?.id==='editor-error',doc.children,true)!;
 assert.equal(alert.attribs.hidden,'');assert.equal(alert.attribs.tabindex,'-1');assert.equal(alert.attribs.role,'alert');
 assert.ok(findOne(n=>n.attribs?.['data-slot']==='alert-description',doc.children,true));
});
