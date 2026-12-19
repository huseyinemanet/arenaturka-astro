import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { setTimeout as pause } from 'node:timers/promises';
import { createGameReader } from '../src/lib/games/read-client.mjs';
const dir = mkdtempSync(join(tmpdir(), 'arena-game-reads-'));
process.env.DATA_DIR = dir;
const { db } = await import('../src/lib/db.mjs');
const { recommendationsFor } = await import('../src/lib/games/recommendation-catalog.mjs');
const { similarGames, profilesById } = await import('../src/lib/games/profiles.mjs');
after(() => {
  db.close();
  rmSync(dir, { recursive: true, force: true });
});
for (let id = 1; id <= 10; id++) {
  db.prepare("INSERT INTO games(id,igdb_id,name,url,metadata) VALUES(?,?,?,'',?)").run(
    id,
    id,
    'Orbit ' + id,
    JSON.stringify({ genres: ['Adventure'], themes: ['Fantasy'], franchises: ['Same'] }),
  );
  db.prepare(
    "INSERT INTO game_releases(game_id,platform,region,period,kind,state,updated) VALUES(?,'PC','worldwide',?,'main','planned',1)",
  ).run(id, id < 8 ? '2010-01-01' : '2099-01-01');
}
test('separate reader matches synchronous results and respects committed revisions', async () => {
  const reader = createGameReader();
  try {
    const query = { preferences: { platforms: ['PC'], hidden: [2] } };
    assert.deepEqual(await reader.read('recommend', query), recommendationsFor(db, query.preferences));
    assert.notEqual(reader.status().pid, process.pid);
    const [game] = profilesById(db, [1]);
    assert.deepEqual(
      (await reader.read('similar', 1)).map((g) => g.id),
      similarGames(db, game, 5).map((g) => g.id),
    );
    assert.equal((await reader.read('search', 'Orbit')).games.length, 10);
    db.exec('BEGIN');
    db.prepare('INSERT INTO settings VALUES(?,?)').run(
      'game_profile:1',
      JSON.stringify({ name: 'Changed', recommendation: { excluded: true } }),
    );
    assert.equal((await reader.read('id', 1)).game.name, 'Orbit 1');
    db.exec('COMMIT');
    assert.equal((await reader.read('id', 1)).game, null);
    assert.deepEqual(await reader.read('recommend', query), recommendationsFor(db, query.preferences));
    assert.ok(!(await reader.read('search', 'Orbit')).games.some((g) => g.id === 1));
  } finally {
    reader.close();
  }
});
test('bounded queue abort, crash recovery and private errors', async () => {
  const reader = createGameReader({ capacity: 1 });
  try {
    const controller = new AbortController();
    const pending = reader.read('search', 'private-search', controller.signal);
    await assert.rejects(reader.read('id', 3), /unavailable/);
    controller.abort();
    await assert.rejects(pending, /unavailable/);
    await reader.read('id', 3);
    const pid = reader.status().pid;
    process.kill(pid, 'SIGKILL');
    for (let i = 0; i < 150 && reader.status().pid; i++) await pause(10);
    assert.equal((await reader.read('id', 3)).game.id, 3);
    assert.notEqual(reader.status().pid, pid);
    await assert.rejects(reader.read('other', 'private-search'), {
      message: 'Game reader temporarily unavailable',
    });
  } finally {
    reader.close();
  }
  await assert.rejects(reader.read('id', 1), /unavailable/);
});
