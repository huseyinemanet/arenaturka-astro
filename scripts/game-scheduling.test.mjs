import test from 'node:test';
import assert from 'node:assert/strict';
import { setImmediate as turn } from 'node:timers/promises';
import { gameAdmission, renderScheduler } from '../src/lib/games/capacity.mjs';

test('simultaneous anonymous catalog reads yield to articles and keep FIFO order', async () => {
  const admit = gameAdmission(),
    order = [];
  const first = admit('/oyunlar', () => order.push(1));
  const second = admit('/oyun-cikis-takvimi', () => order.push(2));
  const article = admit('/haber', async () => {
    await turn();
    await turn();
    order.push(0);
  });
  await Promise.all([first, second, article]);
  assert.deepEqual(order, [0, 1, 2]);
});

test('slow articles cannot starve the catalog, errors release the queue', async () => {
  const scheduler = renderScheduler(10);
  const { promise, resolve } = Promise.withResolvers();
  const article = scheduler.regular(() => promise);
  try {
    await assert.rejects(
      scheduler.catalog(() => {
        throw Error('render');
      }),
      /render/,
    );
    assert.equal(await scheduler.catalog(() => 42), 42);
  } finally {
    resolve();
    await article;
  }
});

test('cancelled game renders do not run or consume an active slot', async () => {
  const admit = gameAdmission();
  const controller = new AbortController();
  const pending = admit('/oyunlar', () => assert.fail('cancelled'), controller.signal);
  controller.abort();
  assert.equal((await pending).status, 499);
  assert.deepEqual(
    await Promise.all(Array.from({ length: 4 }, () => admit('/oyunlar', () => true))),
    [true, true, true, true],
  );
});
