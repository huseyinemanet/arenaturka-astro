import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {parseDocument} from 'htmlparser2';
import {findOne} from 'domutils';
import {enhanceControls} from '../src/lib/ui-controls';
import {Input} from '../src/components/ui/input';
import {Button} from '../src/components/ui/button';
import {buttonVariants} from '../src/lib/control-variants';
const node=(html,tag)=>findOne(n=>n.name===tag,parseDocument(html).children,true);
const classes=value=>value.split(/\s+/).sort();
const wrap=(html,admin)=>`<body class="arena-native-site${admin?' arena-management':''}"><div class="${admin?'admin-surface':'public-form'}">${html}</div></body>`;
test('Server and React inputs use identical type-specific styles in public and management forms',()=>{
 for(const type of ['text','email','password','search','number','date','file','color']){
  const html=`<input type="${type}" name="field" aria-label="Alan" required disabled>`;
  const pub=node(enhanceControls(wrap(html,false)),'input'),admin=node(enhanceControls(wrap(html,true)),'input');
  const direct=node(renderToStaticMarkup(React.createElement(Input,{type})),'input');
  assert.deepEqual(classes(pub.attribs.class),classes(admin.attribs.class),type);
  assert.deepEqual(classes(pub.attribs.class),classes(direct.attribs.class),type+' React parity');
  assert.equal(pub.attribs.required,'');assert.equal(admin.attribs.disabled,'');
 }
});
test('Select, textarea and all button variants retain shared appearance across page contexts',()=>{
 const fixtures=['<select name="category" required><option selected value="a">A</option></select>','<textarea name="content" rows="6" required>İçerik</textarea>',...['default','outline','ghost','destructive','secondary','link'].map(v=>`<button type="button" data-ui-variant="${v}" disabled>A</button>`)];
 for(const html of fixtures){
  const tag=html.match(/^<(\w+)/)![1];
  const pub=node(enhanceControls(wrap(html,false)),tag),admin=node(enhanceControls(wrap(html,true)),tag);
  assert.deepEqual(classes(pub.attribs.class),classes(admin.attribs.class),html);
 }
 for(const variant of ['default','outline','ghost','destructive','secondary','link'] as const){
  const direct=node(renderToStaticMarkup(React.createElement(Button,{variant},'A')),'button');
  assert.equal(direct.attribs.class,buttonVariants({variant}),'Client-rendered button uses React classes');
 }
});
test('Public and management native choice inputs preserve browser selection and form semantics',()=>{
 for(const admin of [false,true])for(const type of ['checkbox','radio']){
  const out=enhanceControls(wrap(`<label>Seç<input type="${type}" name="choice" value="yes" checked required disabled></label>`,admin));
  const input=node(out,'input');assert.equal(input.attribs['data-slot'],undefined);assert.equal(input.attribs.checked,'');assert.equal(input.attribs.disabled,'');assert.equal(input.attribs.value,'yes');assert.equal(input.attribs.class,undefined);
  assert.match(node(out,'label').attribs.class,/flex-row/);
 }
});
