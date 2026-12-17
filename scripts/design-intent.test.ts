import test,{after} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {astroRenderer} from './helpers/render-astro.mjs';
import {topicLabel} from '../src/lib/topic-label.mjs';
const dir=mkdtempSync(join(tmpdir(),'arena-design-intent-'));process.env.DATA_DIR=dir;
const {db}=await import('../src/lib/db.mjs');
const {calendar}=await import('../src/lib/games/calendar.mjs');
const renderer=await astroRenderer();
after(async()=>{await renderer.close();db.close();rmSync(dir,{recursive:true,force:true});});
test('Public topic labels normalize known legacy names and preserve unknown brand spelling',()=>{
 for(const [input,expected] of [['#TeknikDestek','Teknik Destek'],['minecraft','Minecraft'],['KnightOnline','Knight Online'],['OyunRehberi','Oyun Rehberi'],['NVIDIA','NVIDIA'],['iPhone','iPhone'],['Counter-Strike 2','Counter-Strike 2']])assert.equal(topicLabel(input),expected);
});
test('Personal calendar distinguishes no follows from empty dates and filtered results',async()=>{
 for(const [personal,followedCount,query,title] of [[true,0,'','Henüz oyun takip etmiyorsun'],[true,0,'?platform=pc','Henüz oyun takip etmiyorsun'],[true,1,'','Bu dönemde çıkış yok'],[false,0,'','Bu dönemde çıkış yok']] as const){
  const url=new URL('https://arenaturka.com/hesabim/takvim'+query);
  const data=calendar(db,url,'',0);
  const html=await renderer.render('src/components/Calendar.astro',{data,personal,followedCount},{},{request:new Request(url),locals:{member:null}});
  assert.ok(html.includes(title),title);
  if(personal&&followedCount===0){assert.match(html,/href="\/oyunlar"[^>]*>Oyunları keşfet/);assert.doesNotMatch(html,/Bu dönemde çıkış yok/);}
 }
});
