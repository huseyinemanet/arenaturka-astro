import test,{after} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {parseDocument} from 'htmlparser2';
import {findAll} from 'domutils';
import {astroRenderer} from './helpers/render-astro.mjs';
const dir=mkdtempSync(join(tmpdir(),'arena-mobile-account-'));process.env.DATA_DIR=dir;
const {db}=await import('../src/lib/db.mjs');
const renderer=await astroRenderer();
after(async()=>{await renderer.close();db.close();rmSync(dir,{recursive:true,force:true});});
test('Mobile access keeps the account portal available and exposes administration only to administrators',async()=>{
 for(const [member,admin,hasAdmin] of [[null,null,false],[null,{id:1},true],[{member_id:1,display_name:'Fixture',role:'member'},null,false],[{member_id:1,display_name:'Fixture',role:'admin'},null,true]] as const){
  const html=await renderer.render('src/components/native/MobileMemberAccess.astro',{}, {}, {locals:{member,admin},request:new Request('https://arenaturka.com/admin/haberler')});
  const nodes=parseDocument(html).children;
  const links=findAll(node=>node.name==='a',nodes);
  assert.equal(links.some(node=>node.attribs.href==='/admin'),hasAdmin);
  assert.equal(findAll(node=>node.attribs&&'data-header-member-menu' in node.attribs,nodes).length,member||admin?1:0);
  assert.equal(links.some(node=>node.attribs.href==='/hesabim'),!!member);
  if(!member&&!admin)assert.match(html,/Giriş yap/);
 }
});
