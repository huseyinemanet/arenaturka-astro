import test from 'node:test';
import assert from 'node:assert/strict';
import {localWorkers, workers} from './runtime-roles.mjs';

test('One owner per worker throughout the rollout and rollback', () => {
  const separated = [];
  for (const stage of ['all','seo','background','mail','payment']) {
    if (stage !== 'all') separated.push(stage);
    const local = localWorkers(stage);
    const remote = separated.flatMap(role => localWorkers(stage, role));
    assert.deepEqual([...remote, ...local], Object.keys(workers));
  }
  assert.deepEqual(localWorkers('payment'), []);
  assert.throws(() => localWorkers('unknown'));
  assert.throws(() => localWorkers('payment', 'unknown'));
});
