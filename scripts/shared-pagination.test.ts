import test from 'node:test';
import assert from 'node:assert/strict';
import {parseDocument} from 'htmlparser2';
import {findAll,findOne,getOuterHTML} from 'domutils';
import {pagination} from '../src/lib/pagination.mjs';
import {adminPage,adminListUrl} from '../src/lib/admin-pagination.mjs';
import {enhanceControls} from '../src/lib/ui-controls';
const doc=(html:string,admin=false)=>parseDocument(enhanceControls(`<body class="arena-native-site${admin?' arena-management':''}"><div class="${admin?'admin-surface':'archive'}">${html}</div></body>`));
test('Public and management pagination have identical controls, focus classes and states',()=>{
 for(const page of [1,8,16]){
  const publicDoc=doc(pagination({page,base:'/haberler'},303,20));
  const adminDoc=doc(pagination({page:adminPage(page,303,20)},303,20,p=>adminListUrl('/admin/yazilar','q=Switch+2&kategori=308',p)),true);
  const normalize=d=>findAll(n=>['a','span'].includes(n.name)&&!!n.attribs?.class, d.children).map(n=>({...n.attribs,href:undefined,'data-admin-field':undefined}));
  assert.deepEqual(normalize(publicDoc),normalize(adminDoc));
  const current=findAll(n=>n.attribs?.['aria-current']==='page',adminDoc.children);assert.equal(current.length,1);assert.match(getOuterHTML(current[0]),new RegExp(`>${page}<`));
  assert.equal(findAll(n=>n.attribs?.['aria-disabled']==='true',adminDoc.children).length,page===1||page===16?1:0);
 }
});
test('Shared pagination escapes its label, retains filters and omits single pages',()=>{
 const html=pagination({page:2},200,20,p=>adminListUrl('/admin/yazilar','q=%22%3E%3Cx%3E&durum=published',p),'Haberler & sayfalar');
 const nav=findOne(n=>n.name==='nav',parseDocument(html).children,true);assert.equal(nav.attribs['aria-label'],'Haberler & sayfalar');
 assert.match(html,/q=%22%3E%3Cx%3E&amp;durum=published/);assert.doesNotMatch(html,/<x>/);
 assert.equal(pagination({page:1,base:'/haberler'},0,20),'');assert.equal(pagination({page:1,base:'/haberler'},20,20),'');
});
