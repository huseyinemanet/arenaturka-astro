import assert from 'node:assert/strict';
import {db} from '../src/lib/db.mjs';
import {advisorCovers, publicGames, catalogPage, gameBySlug, similarGames} from '../src/lib/games/profiles.mjs';
import {recommendationCatalog,recommendationsFor,recommendationById} from '../src/lib/games/recommendation-catalog.mjs';
import {calendar} from '../src/lib/games/calendar.mjs';

assert.equal(process.env.ARENA_ISOLATED_RELEASE, '1');
const heap = () => Math.round(process.memoryUsage().heapUsed / 1048576);
function measure(step, read) {
  global.gc();
  const before = heap();
  const start = performance.now();
  const result = read();
  const elapsedMs = Math.round(performance.now() - start);
  const after = heap();
  global.gc();
  console.log('CATALOG', step, JSON.stringify({
    elapsedMs, before, after,
    retained:heap(), maxRssMiB:Math.round(process.resourceUsage().maxRSS / 1024)
  }));
  return result;
}
console.log('CATALOG rows', JSON.stringify(db.prepare(
  'SELECT (SELECT count(*) FROM games) games, (SELECT count(*) FROM game_releases) releases'
).get()));
const images = measure('advisor-covers', () => advisorCovers(db));
measure('month', () => calendar(db,new URL('https://arenaturka.com/oyun-cikis-takvimi?donem=month&tarih=2026-12-20'),'',0,'cards'));
const first = measure('directory', () => catalogPage(db,1));
if(first.games.length){
  const profile = measure('profile', () => gameBySlug(db,first.games[0].slug));
  assert.equal(profile.id,first.games[0].id);
  measure('similar', () => similarGames(db,profile,5));
}
// Retain the legacy full-catalog pressure and cover-order check.
const games = measure('catalog', () => publicGames(db));
assert.equal(first.total,games.length);
assert.deepEqual(first.games.map(g=>g.slug), games.slice(0,48).map(g=>g.slug));
const cover = game => game.cover || game.cover_id;
assert.deepEqual(images.map(cover), games.filter(cover).slice(0,3).map(cover));
const catalog = measure('advisor', () => recommendationCatalog(db));
if(catalog.length)assert.equal(recommendationById(db,catalog[0].id)?.id,catalog[0].id);
const result=measure('rank', () => recommendationsFor(db,{}));
assert.ok(result.games.length<=7 && result.upcoming.length<=3);
measure('filtered', () => calendar(db,new URL('https://arenaturka.com/oyun-cikis-takvimi?tur=Action'),'',0,'cards'));
measure('search', () => calendar(db,new URL('https://arenaturka.com/oyun-cikis-takvimi?q=Grand'),'',0,'cards'));
console.log('PASS catalog memory and matching cover order');
db.close();
