import test from 'node:test';
import assert from 'node:assert/strict';
import {astroRenderer} from './helpers/render-astro.mjs';
test('Shared chart renders daily comments with exact dates, proportional scale and keyboard targets',async()=>{
 const renderer=await astroRenderer();
 try{
  const html=await renderer.render('src/components/PublicationChart.astro',{daily:true,id:'comment-activity',months:[{month:'2026-10-31',n:0},{month:'2026-11-01',n:3}]});
  assert.match(html,/1 Kasım 2026: 3 yorum/);assert.match(html,/31 Ekim 2026: 0 yorum/);
  assert.match(html,/--bar-height:75%/);assert.match(html,/En yoğun gün/);assert.match(html,/comment-activity-tip-1/);
  assert.match(html,/Dönemdeki payı: %100/);assert.equal((html.match(/type="button"/g)||[]).length,2);
  const monthly=await renderer.render('src/components/PublicationChart.astro',{months:[{month:'2026-10',n:400}]});
  assert.match(monthly,/Ekim 2026: 400 haber/);assert.match(monthly,/En yoğun ay/);
  const empty=await renderer.render('src/components/PublicationChart.astro',{daily:true,months:[{month:'2026-11-01',n:0}]});
  assert.doesNotMatch(empty,/NaN|En yoğun gün/);
 }finally{await renderer.close();}
});
