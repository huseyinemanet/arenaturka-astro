import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
process.env.ARENA_PERFORMANCE='1';
const {instrumentDatabase,withRequestPerformance,requestMemo,performanceSnapshot,measureSync}=await import('../src/lib/request-performance.mjs');
test('direct statements are measured without storing parameters and request memo is isolated',async()=>{
 const db=instrumentDatabase(new DatabaseSync(':memory:'));
 db.exec('CREATE TABLE sample(value TEXT)');
 await withRequestPerformance('/',async()=>{
  db.prepare('INSERT INTO sample VALUES(?)').run('private-secret');
  assert.equal(db.prepare('SELECT value FROM sample').get().value,'private-secret');
  let count=0;assert.equal(requestMemo('x',()=>++count),1);assert.equal(requestMemo('x',()=>++count),1);
  db.prepare('DELETE FROM sample').run();assert.equal(requestMemo('x',()=>++count),2);
 });
 await withRequestPerformance('/',async()=>assert.equal(requestMemo('x',()=>9),9));
 const snapshot=performanceSnapshot();assert.equal(snapshot.routes.home[0].sqlCount,3);assert.ok(snapshot.routes.home[0].sqlMs>=0);assert.ok(!JSON.stringify(snapshot).includes('private-secret'));db.close();
});

test('generation fences have aggregate timing and no token data',async()=>{await withRequestPerformance('/fixture',async()=>measureSync('generation',()=>42));const snapshot=performanceSnapshot();assert.equal(snapshot.totals['detail-or-page'].generationCount,1);assert(snapshot.totals['detail-or-page'].generationMs>=0);});
