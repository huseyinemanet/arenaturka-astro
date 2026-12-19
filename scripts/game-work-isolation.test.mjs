import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { matchingIndex, affectedPosts } from '../src/lib/games/matching-index.mjs';
import { gameAdmission, gameDelay } from '../src/lib/games/capacity.mjs';
import { ruleDetector } from '../src/lib/games/detection.mjs';
import { putGame, addVerifiedAlias } from '../src/lib/games/repository.mjs';
const dir = mkdtempSync(join(tmpdir(), 'arena-isolation-'));
process.env.DATA_DIR = dir;
const { db } = await import('../src/lib/db.mjs');
const { recommendationCatalog } = await import('../src/lib/games/recommendation-catalog.mjs');
const { publicGames } = await import('../src/lib/games/profiles.mjs');
const { calendar } = await import('../src/lib/games/calendar.mjs');
after(() => {
  db.close();
  rmSync(dir, { recursive: true, force: true });
});
const first = putGame(db, {
  id: 1,
  name: 'The First',
  aliases: ['First', 'TF'],
  url: '',
  metadata: { type: 'Main Game' },
});
putGame(db, {
  id: 2,
  name: 'First Light',
  aliases: ['First', 'Light'],
  url: '',
  metadata: { parentId: 1, type: 'Expansion', parentAliases: ['The First'] },
});
putGame(db, { id: 3, name: 'Unrelated', url: '' });

test('index preserves full detector decisions and collision evidence, handles edits and rollback', () => {
  const index = matchingIndex(db);
  assert.equal(matchingIndex(db), index);
  for (const title of [
    'The First',
    'First Light',
    'TF',
    'First',
    'First Light ve The First',
    'First Light’ın',
    'First 2',
    'Light',
  ]) {
    const article = {
      title,
      content: '<p>' + title + ' için haber</p>',
      excerpt: '',
      tags: ['#TheFirst'],
      category: 'The First',
    };
    const selected = index.select(article);
    assert(selected.length < index.all.length);
    assert.deepEqual(ruleDetector.detect(article, selected), ruleDetector.detect(article, index.all));
  }
  db.exec('BEGIN');
  addVerifiedAlias(db, first, 'Rollback Only', 'test');
  assert(matchingIndex(db).all.some((a) => a.normalized === 'rollback only'));
  db.exec('ROLLBACK');
  addVerifiedAlias(db, first, 'Committed', 'test');
  const next = matchingIndex(db);
  assert.notEqual(next, index);
  assert(!next.all.some((a) => a.normalized === 'rollback only'));
  assert(next.all.some((a) => a.normalized === 'committed'));
  const ids = [{ post_id: 123 }];
  assert.equal(affectedPosts(db, ids, 0, 999), ids);
  assert.equal(affectedPosts(db, ids, 998, 999), ids);
});

test('coverage changes reuse game metadata, advisor ignores unrelated writes and refreshes real price changes', (t) => {
  const now = Date.now();
  let clock = now;
  t.mock.method(Date, 'now', () => clock);
  const before = publicGames(db),
    advisor = recommendationCatalog(db);
  db.exec(
    "UPDATE game_projection_revision SET revision=revision+1 WHERE domain='catalog'; INSERT INTO settings VALUES('game_price:1','{\"retryAt\":4}')",
  );
  assert.equal(publicGames(db)[0].metadata, before[0].metadata);
  assert.equal(recommendationCatalog(db), advisor);
  db.prepare("UPDATE settings SET value=? WHERE key='game_price:1'").run(
    JSON.stringify({ free: true, at: now }),
  );
  const priced = recommendationCatalog(db);
  assert.equal(priced.find((g) => g.id === first).free, true);
  clock += 60000;
  assert.equal(recommendationCatalog(db), priced);
  clock += 7 * 86400000;
  assert.equal(recommendationCatalog(db).find((g) => g.id === first).free, false);
});

test('shared calendar grouping never includes personal or query-specific results', () => {
  db.exec(
    "INSERT INTO game_releases(game_id,platform,region,period,kind,state,updated) VALUES(1,'PC','worldwide','2027-01-01','main','planned',1)",
  );
  const url = new URL('https://example.invalid/');
  const first = calendar(db, url);
  first.list.pop();
  first.counts.clear();
  assert.equal(calendar(db, url).list.length, 1);
  assert.equal(calendar(db, url, '', 99).list.length, 0);
  url.searchParams.set('q', 'unrelated');
  assert.equal(calendar(db, url).list.length, 0);
  url.search = '';
  assert.equal(calendar(db, url).counts.get('2027-01-01'), 1);
});

test('worker pressure backoff and separate anonymous admission recover after saturation, failure and time', async () => {
  assert.deepEqual(
    [50, 88, 96].map((n) => gameDelay(n, 100, 0, 0)),
    [25, 150, 500],
  );
  assert.equal(gameDelay(0, 0, 6, 0), 500);
  let clock = 0,
    release;
  const admit = gameAdmission(() => clock),
    hold = new Promise((r) => {
      release = r;
    });
  const tasks = Array.from({ length: 4 }, () => admit('/oyun/test', () => hold));
  const ok = () => new Response('ok');
  const busy = await admit('/oyun-cikis-takvimi', ok);
  assert.equal(busy.status, 429);
  assert.equal(busy.headers.get('Retry-After'), '2');
  assert.equal((await admit('/', ok)).status, 200);
  assert.equal((await admit('/api/ne-oynasam', ok)).status, 200);
  release();
  await Promise.all(tasks);
  await assert.rejects(
    admit('/oyun/test', () => {
      throw Error('render');
    }),
  );
  for (let i = 0; i < 3; i++) assert.equal((await admit('/oyun/test', ok)).status, 200);
  assert.equal((await admit('/oyun/test', ok)).status, 429);
  clock += 1000;
  assert.equal((await admit('/oyun/test', ok)).status, 200);
});
