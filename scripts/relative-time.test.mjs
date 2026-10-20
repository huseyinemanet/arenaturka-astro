import test from 'node:test';
import assert from 'node:assert/strict';
import {relativeTime,absoluteTime,timeDate} from '../src/lib/relative-time.mjs';
const now=Date.parse('2026-10-19T09:00:00Z');
test('Unix seconds and host ISO timestamps resolve to the same date',()=>{
 assert.equal(timeDate(now/1000).toISOString(),timeDate('2026-10-19T09:00:00Z').toISOString());
});
test('Turkish relative dates cover recent, past and future values',()=>{
 assert.equal(relativeTime(new Date(now-15000),now),'az önce');
 assert.equal(relativeTime(new Date(now-120000),now),'2 dakika önce');
 assert.equal(relativeTime(new Date(now-7200000),now),'2 saat önce');
 assert.equal(relativeTime(new Date(now-86400000),now),'dün');
 assert.equal(relativeTime(new Date(now+86400000),now),'yarın');
 assert.equal(relativeTime(new Date(now-8*86400000),now),'1 hafta önce');
 assert.equal(relativeTime(new Date(now-35*86400000),now),'1 ay önce');
 assert.equal(relativeTime(new Date(now-370*86400000),now),'1 yıl önce');
});
test('calendar dates use Istanbul midnight regardless of host timezone',()=>{
 const midnight=Date.parse('2026-10-19T21:01:00Z');
 assert.equal(relativeTime('2026-10-19T20:59:00Z',midnight,true),'dün');
 assert.equal(relativeTime(new Date(midnight),midnight,true),'bugün');
 assert.equal(relativeTime('2026-10-17T22:00:00Z',midnight,true),'2 gün önce');
});
test('absolute tooltip preserves exact Istanbul date and time',()=>{
 assert.match(absoluteTime('2026-10-19T09:00:00Z'),/19 Ekim 2026.*12:00:00/);
 assert.match(absoluteTime('2026-10-19T09:00:00Z'),/Türkiye saati/);
});
test('missing and invalid dates do not appear as recent measurements',()=>{
 for(const value of [null,undefined,'','invalid']){
  assert.equal(timeDate(value),null);assert.equal(relativeTime(value,now),'Henüz ölçülmedi');
 }
});

test('Day labels use calendar distance for dates more than 24 hours old',()=>{
 assert.equal(relativeTime('2026-10-17T15:00:00Z',Date.parse('2026-10-19T06:00:00Z')),'2 gün önce');
});
