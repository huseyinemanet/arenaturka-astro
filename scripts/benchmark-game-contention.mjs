// Run from a production build, with a migrated offline fixture. No external HTTP.
import { DatabaseSync, backup } from 'node:sqlite';
import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { request } from 'node:http';
import { once } from 'node:events';
import { setTimeout as sleep } from 'node:timers/promises';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import assert from 'node:assert/strict';

const rounds = Number(process.argv[3] ?? 150);
assert.ok(
  process.argv[2] && Number.isSafeInteger(rounds) && rounds >= 10,
  'Expected offline SQLite filename and at least 10 rounds',
);
const host = '127.0.0.1';
const dir = mkdtempSync(join(tmpdir(), 'arena-http-'));
let child, port;
function read(path) {
  return new Promise((resolve, reject) => {
    const start = performance.now();
    const req = request(
      { host, port, path, headers: { Host: 'arenaturka.com', 'X-Forwarded-Proto': 'https' } },
      (res) => {
        res.on('error', reject);
        res.on('end', () =>
          res.statusCode === 200
            ? resolve(performance.now() - start)
            : reject(Error('HTTP ' + res.statusCode)),
        );
        res.resume();
      },
    );
    req.on('error', reject);
    req.setTimeout(15000, () => req.destroy(Error('HTTP timeout')));
    req.end();
  });
}
try {
  const db = new DatabaseSync(process.argv[2], { readOnly: true });
  let post;
  try {
    post =
      '/' +
      encodeURIComponent(
        db
          .prepare(
            "SELECT slug FROM posts WHERE status='published' ORDER BY created_at DESC,id DESC LIMIT 1",
          )
          .get().slug,
      );
    await backup(db, join(dir, 'arena.sqlite'));
  } finally {
    db.close();
  }
  const probe = createServer();
  probe.listen(0, host);
  await once(probe, 'listening');
  port = probe.address().port;
  probe.close();
  await once(probe, 'close');
  child = spawn(process.execPath, ['dist/server/entry.mjs'], {
    env: {
      HOST: host,
      PORT: String(port),
      DATA_DIR: dir,
      ARENA_SCHEMA_PREPARED: '1',
      ARENA_GAME_READS: '1',
      SITE_ENV: 'production',
      PUBLIC_SITE_URL: 'https://arenaturka.com',
    },
    stdio: ['ignore', 'ignore', 'inherit'],
  });
  for (let i = 0; i < 50; i++) {
    await sleep(200);
    try {
      await read('/');
      break;
    } catch (e) {
      if (i === 49 || child.exitCode !== null) throw e;
    }
  }
  const paths = [
    post,
    '/oyunlar',
    '/oyun-cikis-takvimi?q=Grand',
    '/api/ne-oynasam?p=%7B%7D',
    '/api/ne-oynasam?id=1',
  ];
  const samples = Array.from({ length: 6 }, () => []);
  for (const path of paths) await read(path);
  // Alternate the order of control and load. Rotate the article's place
  // in each batch, and pace both batches equally below the admission limits.
  for (let i = 0; i < rounds + 5; i++) {
    for (const mixed of i % 2 ? [true, false] : [false, true]) {
      const t = performance.now();
      const indices = mixed ? paths.map((_, j) => (i + j) % paths.length) : [0];
      await Promise.all(
        indices.map(async (j) => {
          const ms = await read(paths[j]);
          if (i >= 5) samples[mixed ? j + 1 : 0].push(ms);
        }),
      );
      await sleep(Math.max(1, t + 510 - performance.now()));
    }
  }
  const p95 = samples.map((times, i) => {
    times.sort((a, b) => a - b);
    const q = (p) => Number(times[Math.ceil(rounds * p) - 1].toFixed(2));
    console.log(
      JSON.stringify({
        route: ['control', 'mixed', ...paths.slice(1)][i],
        rounds,
        p50: q(0.5),
        p95: q(0.95),
        p99: q(0.99),
      }),
    );
    return q(0.95);
  });
  console.log(JSON.stringify({ articleP95GrowthPct: +((p95[1] / p95[0] - 1) * 100).toFixed(2) }));
} finally {
  if (child?.pid && child.exitCode === null && child.signalCode === null) {
    const exited = once(child, 'exit');
    child.kill();
    const timer = setTimeout(() => child.kill('SIGKILL'), 3000);
    try {
      await exited;
    } finally {
      clearTimeout(timer);
    }
  }
  rmSync(dir, { recursive: true, force: true });
}
