import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { astroRenderer } from './helpers/render-astro.mjs';

const dir = mkdtempSync(join(tmpdir(), 'arena-calendar-window-'));
process.env.DATA_DIR = dir;
const { db } = await import('../src/lib/db.mjs');
const { calendar, calendarSlice, monday } = await import('../src/lib/games/calendar.mjs');
const { today, shift } = await import('../src/lib/games/releases.mjs');
after(() => {
  db.close();
  rmSync(dir, { recursive: true, force: true });
});
const url = (q) => new URL('https://arenaturka.com/oyun-cikis-takvimi' + q);
const page = (q, path = '') => calendar(db, url(q), path, 0, true);
const game = db.prepare("INSERT INTO games(id,igdb_id,name,url,metadata) VALUES(?,?,?,'',?)");
const add =
  db.prepare(`INSERT INTO game_releases(game_id,platform,period,kind,state,region,updated,pinned,hidden)
 VALUES(?,?,?,?,?,'worldwide',1,?,?)`);
for (let i = 1; i <= 100; i++) {
  game.run(
    i,
    i,
    'Orbit ' + String(i).padStart(3, '0'),
    JSON.stringify({ genres: [i === 100 ? 'Adventure' : 'Shooter'], gameModes: ['Single player'] }),
  );
  add.run(
    i,
    'PC',
    i <= 85 ? '2032-12-15' : shift(today(), i),
    i === 87 ? 'dlc' : 'main',
    i === 88 ? 'canceled' : 'planned',
    +(i === 99),
    +(i === 89),
  );
}
add.run(1, 'PS5', '2032-12-15', 'main', 'planned', 0, 0);
add.run(2, 'PC', '2032-12', 'main', 'planned', 0, 0);
add.run(3, 'PC', '2032', 'main', 'planned', 0, 0);
add.run(4, 'PC', '2033-01-01', 'main', 'planned', 0, 0);
add.run(5, 'PC', '2032-11-30', 'main', 'planned', 0, 0);
add.run(6, 'PC', '2032-12-16', 'main', 'delayed', 0, 0);
add.run(99, 'PS5', shift(today(), 99), 'main', 'planned', 0, 0);
db.exec(
  "INSERT INTO members(id,login,display_name,registered_at) VALUES(1,'demo','Demo',1); INSERT INTO game_follows VALUES(1,100,1)",
);
test('public date windows preserve result order, grid counts, sidebars and global options', () => {
  for (const [query, path] of [
    ['', ''],
    ['', '2032/aralik'],
    ['', '2032'],
    ['?tarih=2032-12-30&donem=week', ''],
    ['?donem=recent', ''],
    ['?donem=today', ''],
    ['?donem=soon', ''],
    ['?donem=unknown', ''],
    ['', 'ertelenenler'],
    ['?platform=PS5', ''],
    ['?q=Orbit', ''],
  ]) {
    const full = calendar(db, url(query), path),
      fast = page(query, path);
    assert.deepEqual(fast.sorted, full.sorted);
    const grid = monday(full.anchor.slice(0, 7) + '-01');
    for (let i = 0; i < 42; i++)
      assert.equal(fast.counts.get(shift(grid, i)), full.counts.get(shift(grid, i)));
    if (!fast.options) continue;
    const popular = [
      ...new Map(
        full.list
          .filter((r) => r.period >= full.now && r.state !== 'released' && r.followers)
          .map((r) => [r.game_id, r]),
      ).values(),
    ]
      .sort((a, b) => b.followers - a.followers)
      .slice(0, 5);
    const featured = full.list
      .filter((r) => r.period > full.now && r.period.length === 10)
      .sort((a, b) => b.pinned - a.pinned || b.articles - a.articles)
      .slice(0, 4);
    assert.deepEqual(
      fast.popular.map((r) => r.id),
      popular.map((r) => r.id),
    );
    assert.deepEqual(
      fast.featured.map((r) => r.id),
      featured.map((r) => r.id),
    );
    assert.deepEqual(
      fast.options,
      ['genres', 'modes'].map((k) =>
        [...new Set(full.all.flatMap((r) => r[k]))]
          .sort((a, b) => a.localeCompare(b, 'tr'))
          .map((x) => [x, x]),
      ),
    );
  }
});
test('bounded detail rows preserve filters, grouping, sidebars and member isolation',()=>{
  db.exec(`INSERT INTO game_follows VALUES(1,1,1);
    INSERT INTO settings VALUES('game_profile:1','{"name":"İzmir","price":{"free":true},"metadata":{"turkishSupport":["ui"]}}')`);
  try{
    for(const [query,path,member] of [
      ['?q=izmir','',0],['?dil=tr&ucretsiz=1','',0],['?platform=PS5','',0],
      ['?platform=PC&sayfa=24&tarih=2032-12-01','',0],['?donem=unknown','',0],
      ['?tip=dlc','',0],['?tur=Macera','',0],['','ertelenenler',0],
      ['?tarih=2032-12-01','',1],['?tarih=2032-12-01','',2],
      ['?q=Orbit&tarih=2032-12-01','',0],
    ]){
      const request=url(query);
      const full=calendar(db,request,path,member);
      const fast=calendar(db,request,path,member,'cards');
      const expected=calendarSlice(full.sorted,request.searchParams,full.anchor,full.range,full.now,full.section,!!member);
      assert.deepEqual(fast.slice,expected);
      assert.deepEqual(fast.counts,full.counts);
      assert.deepEqual(fast.sorted.map(r=>r.id),full.sorted.map(r=>r.id));
      assert.deepEqual(fast.featured,full.list.filter(r=>r.period>full.now && r.period.length===10)
        .sort((a,b)=>b.pinned-a.pinned||b.articles-a.articles).slice(0,4));
      assert.deepEqual(fast.popular,[...new Map(full.list.filter(r=>r.period>=full.now && r.state!=='released' && r.followers)
        .map(r=>[r.game_id,r])).values()].sort((a,b)=>b.followers-a.followers).slice(0,5));
      if(member===2)assert.deepEqual(fast.suggestions,[]);
      if(member===1)assert.ok(fast.suggestions.length && fast.suggestions.every(g=>g.title!=='İzmir'));
    }
  }finally{db.exec("DELETE FROM settings WHERE key='game_profile:1'; DELETE FROM game_follows WHERE game_id=1");}
});
test('outside-window entries stay out of the monthly detail query but remain discoverable', () => {
  const empty = page('?tarih=2001-01-01');
  assert.equal(empty.all.length, 0);
  assert.equal(
    empty.nextPeriod,
    calendar(db, url('?tarih=2001-01-01')).list.find((r) => r.period.length === 10 && r.period >= empty.end)
      .period,
  );
  assert.equal(page('?tarih=2032-12-01').sorted[0].ports.length, 2);
  db.exec('UPDATE game_releases SET hidden=1 WHERE game_id=100');
  assert.equal(page('').popular.length, 0);
  assert(!page('').options[0].some(([name]) => name === 'Macera'));
});
test('public SSR pagination keeps 24 initial cards, then 60 and the remaining rows without gaps', async () => {
  const renderer = await astroRenderer();
  try {
    const names = [];
    let request = url('?tarih=2032-12-01');
    for (const count of [24, 60, 3]) {
      const data = calendar(db, request, '', 0, true);
      const html = await renderer.render(
        'src/components/Calendar.astro',
        { data },
        {},
        { request: new Request(request), locals: { member: null } },
      );
      const cards = [...html.matchAll(/class="rc-name"[^>]*>([^<]+)/g)].map((m) => m[1]);
      assert.equal(cards.length, count);
      names.push(...cards);
      const next = html.match(/href="([^"]+)"[^>]*rel="next"/)?.[1];
      if (count === 3) assert.equal(next, undefined);
      else request = new URL(next.replaceAll('&amp;', '&'), request);
    }
    assert.deepEqual(
      names,
      page('?tarih=2032-12-01').sorted.map((r) => r.title),
    );
  } finally {
    await renderer.close();
  }
});

test('filtered current windows keep historical filter options and deep links without loading past cards',()=>{
  db.exec('BEGIN');
  try{
    game.run(300,300,'Historic',JSON.stringify({genres:['Historic only']}));
    add.run(300,'PC','2001-01-05','main','planned',0,0);
    const current=calendar(db,url('?platform=PC'),'',0,'cards');
    assert.ok(current.options[0].some(([name])=>name==='Historic only'));
    assert.ok(!current.list.some(r=>r.game_id===300));
    const past=calendar(db,url('?platform=PC&tarih=2001-01-01'),'',0,'cards');
    assert.deepEqual(past.slice.pageRows.map(r=>r.title),['Historic']);
    const year=today().slice(0,4);
    const january=url('?platform=PC&tarih='+year+'-01-01');
    const full=calendar(db,january);
    const limited=calendar(db,january,'',0,'cards');
    const start=monday(year+'-01-01');
    for(let i=0;i<42;i++)assert.equal(limited.counts.get(shift(start,i)),full.counts.get(shift(start,i)));
  }finally{db.exec('ROLLBACK');}
});
