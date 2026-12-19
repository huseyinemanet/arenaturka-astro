import { request as httpRequest } from 'node:http';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
// Always creates synthetic data and a private child server. Never targets live data.
const dir = mkdtempSync(join(tmpdir(), 'arena-calendar-http-'));
process.env.DATA_DIR = dir;
delete process.env.ARENA_SCHEMA_PREPARED;
const { db, run } = await import('../src/lib/db.mjs');
db.exec('PRAGMA busy_timeout=5000');
const now = Math.floor(Date.now() / 1000);
run(
  "INSERT INTO members(id,login,display_name,email,registered_at,source_active) VALUES(1,'reader','Reader','reader@example.test',?,1)",
  now,
);
run("INSERT INTO categories(id,name,slug) VALUES(1,'Fixture','fixture')");
for (const id of [1, 2, 3])
  run(
    'INSERT INTO posts(id,title,slug,content,category_id,author_id,status,created_at,updated_at) VALUES(?,?,?,?,1,1,?,?,?)',
    id,
    'Like fixture ' + id,
    'like-fixture-' + id,
    '<p>Body</p>',
    id === 3 ? 'draft' : 'published',
    now,
    now,
  );
const socket = createServer();
await new Promise((resolve) => socket.listen(0, '127.0.0.1', resolve));
const port = socket.address().port;
await new Promise((resolve) => socket.close(resolve));
let child,
  output = '';
const base = 'http://127.0.0.1:' + port;
function call(path, { method = 'GET', cookies = '', data, headers = {} } = {}) {
  return new Promise((resolve, reject) => {
    const req = httpRequest(
      base + path,
      {
        method,
        headers: {
          Host: 'arenaturka.com',
          'X-Forwarded-Proto': 'https',
          Origin: 'https://arenaturka.com',
          cookie: cookies,
          ...(data ? { 'Content-Type': 'application/json' } : {}),
          ...headers,
        },
      },
      (res) => {
        const chunks = [];
        res.on('data', (chunk) => chunks.push(chunk));
        res.on('end', () =>
          resolve(new Response(Buffer.concat(chunks), { status: res.statusCode, headers: res.headers })),
        );
      },
    );
    req.on('error', reject);
    req.end(data);
  });
}
async function start() {
  child = spawn(process.execPath, ['dist/server/entry.mjs'], {
    env: { ...process.env, DATA_DIR: dir, HOST: '127.0.0.1', PORT: String(port) },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  child.stdout.on('data', (d) => (output += d));
  child.stderr.on('data', (d) => (output += d));
  for (let i = 0; i < 150; i++) {
    try {
      await call('/api/takvim');
      return;
    } catch {
      if (child.exitCode !== null) throw new Error(output);
      await new Promise((r) => setTimeout(r, 100));
    }
  }
  throw new Error(output);
}
async function stop() {
  if (child && child.exitCode === null) {
    child.kill('SIGTERM');
    await new Promise((resolve) => child.once('exit', resolve));
  }
}
import { digest } from '../src/lib/core.mjs';
import { record, today } from '../src/lib/games/releases.mjs';
import { randomBytes } from 'node:crypto';
try {
  const raw = randomBytes(32).toString('hex'),
    admin = randomBytes(32).toString('hex');
  const cookies = 'arena_member=' + raw;
  run("INSERT INTO member_sessions VALUES(?,1,'reader-form',0)", digest(raw));
  run("INSERT INTO admins VALUES(1,'test','disabled')");
  run("INSERT INTO sessions VALUES(?,1,'editor-form',?)", digest(admin), now + 90);
  run("INSERT INTO games(id,igdb_id,name,url) VALUES(1,1,'Example','https://www.igdb.com/games/example')");
  record(
    db,
    1,
    {
      period: today(),
      platform: 'PC',
      region: 'worldwide',
      kind: 'main',
      state: 'planned',
      link: 'https://example.org',
    },
    'test',
    Date.now(),
  );
  await start();
  const path = '/oyun-cikis-takvimi';
  assert.equal((await call(path)).status, 404);
  run('UPDATE game_release_sync SET visible=1');
  for (const p of [path, path + '/pc', path + '?q=Example', '/oyun/example', '/', '/oyunlar']) {
    const res = await call(p);
    assert.equal(res.status, 200, p);
    const html=await res.text();
    if(p==='/' || p==='/oyunlar'){
      // The Dec 17 layout removed the weekly widget from the news home.
      assert.doesNotMatch(html,/class="rc-widget rc-weekly"/,p);
      if(p==='/oyunlar')assert.match(html,/href="\/oyun\/example"/,p);
    }else{
      assert.match(html,/oyun-cikis-takvimi/,p);
      assert.match(html,/Example/,p);
    }
  }
  // Separate the two anonymous batches under the real eight-per-second budget.
  await new Promise(resolve=>setTimeout(resolve,1050));
  const download = await call('/api/takvim?ics=1');
  assert.equal(download.status, 200);
  const event = (await download.text()).replaceAll('\r\n ', '');
  assert.match(event, /DESCRIPTION:Example · Tam sürüm/);
  assert.match(event, /URL:https:\/\/arenaturka\.com\/oyun\/example/);
  const post = (body, headers = {}) =>
    call('/api/takvim', { method: 'POST', cookies, data: JSON.stringify(body), headers });
  const { csrf } = await (await call('/api/takvim', { cookies })).json();
  assert.equal(csrf, 'reader-form');
  assert.equal((await post({ op: 'follow', game: 1 })).status, 403);
  assert.equal((await post({ csrf, op: 'follow', game: 1 }, { Origin: 'https://example.invalid' })).status, 403);
  for (const body of [{ op: 'follow', game: 1 }, { op: 'vote', game: 1, score: 4 }, { op: 'token' }])
    assert.equal((await post({ csrf, ...body })).status, 200);
  const personal = await call('/hesabim/takvim', { cookies });
  assert.equal(personal.status, 200);
  assert.match(personal.headers.get('cache-control'), /private/);
  assert.match(await personal.text(), /Example/);
  const token = db.prepare('SELECT token FROM game_release_reminders').get().token;
  const feed = '/api/takvim?abonelik=' + token;
  assert.match(await (await call(feed)).text(), /BEGIN:VEVENT/);
  assert.equal((await post({ csrf, op: 'revoke' })).status,200);
  assert.equal((await call(feed)).status, 404);
  const editor = '/admin/cikis-takvimi',
    adminCookie = 'arena_admin=' + admin;
  assert.notEqual((await call(editor, { cookies })).status, 200);
  for (const tab of ['genel', 'gecmis', 'ayar', 'duzenle&id=1', 'kontrol', 'liste']) {
    const response = await call(editor + '?sekme=' + tab, { cookies: adminCookie });
    assert.equal(response.status, 200, tab);
  }
  const save = () =>
    call(editor, {
      cookies: adminCookie,
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      data: new URLSearchParams({
        op: 'save',
        csrf: 'editor-form',
        id: '1',
        revision: '1',
        period: '2028-Q1',
        platform: 'PS5',
        kind: 'main',
        state: 'delayed',
        region: 'worldwide',
        link: 'https://example.org',
      }).toString(),
    });
  assert.equal((await save()).status, 303);
  assert.equal((await save()).status, 409);
  console.log(
    'PASS calendar visibility, profiles, member privacy, CSRF, ICS revocation, admin authorization and conflicts',
  );
} catch (e) {
  console.error(output.slice(-1300));
  throw e;
} finally {
  await stop();
  db.close();
  rmSync(dir, { recursive: true, force: true });
}
