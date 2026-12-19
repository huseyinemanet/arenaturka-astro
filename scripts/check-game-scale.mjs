// From an empty, synthetic database only. One process per size for comparable RSS.
// node --expose-gc scripts/check-game-scale.mjs 50000
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import assert from 'node:assert/strict';

const size=Number(process.argv[2]);
assert.ok([50000,100000,500000].includes(size),'Choose 50000, 100000 or 500000 games');
assert.ok(global.gc,'Use --expose-gc');
const data=mkdtempSync(join(tmpdir(),'arena-game-scale-'));
process.env.DATA_DIR=data;
delete process.env.ARENA_SCHEMA_PREPARED;
let db;
try{
  ({db}=await import('../src/lib/db.mjs'));
  const {catalogPage,gameBySlug}=await import('../src/lib/games/profiles.mjs');
  const add=db.prepare("INSERT INTO games(id,igdb_id,name,url,metadata,cover_id) VALUES(?,?,?,'',?,'fixture')");
  const release=db.prepare(`INSERT INTO game_releases(game_id,platform,region,period,kind,state,updated)
    VALUES(?,?,'global',?,'game','confirmed',0)`);
  for(let base=0;base<size;base+=1000){
    db.exec('BEGIN');
    for(let id=base+1;id<=Math.min(size,base+1000);id++){
      const metadata={genres:[id%5?'Adventure':'Action'],themes:['Fantasy'],
        franchises:['Group '+id%500],summary:'a'.repeat(1000),releaseDates:[]};
      add.run(id,id,id%10?'Game '+id:'Aynı İsim '+id%370,JSON.stringify(metadata));
      const date='202'+(id%6+3)+'-12-'+String(1+id%28).padStart(2,'0');
      release.run(id,'PC',date);
      if(id%3)release.run(id,'PS5',date);
    }
    db.exec('COMMIT');
  }
  function measure(label,read){
    global.gc();
    const start=performance.now();
    const value=read();
    const ms=performance.now()-start;
    global.gc();
    const {rss,heapUsed}=process.memoryUsage();
    console.log(JSON.stringify({size,label,ms:Math.round(ms),rssMiB:Math.round(rss/1048576),
      retainedMiB:Math.round(heapUsed/1048576),maxRssMiB:Math.round(process.resourceUsage().maxRSS/1024)}));
    return value;
  }
  const {advanceDirectory}=await import('../src/lib/games/directory.mjs');
  measure('background-index',()=>{while(advanceDirectory(db)){}});
  const first=measure('cold',()=>catalogPage(db,1));
  assert.equal(first.total,size);
  assert.equal(first.games.length,48);
  assert.ok(first.games.every(game=>!('metadata' in game)));
  assert.deepEqual(measure('warm',()=>catalogPage(db,1)),first);
  const last=measure('last',()=>catalogPage(db,Number.MAX_SAFE_INTEGER));
  assert.equal(last.games.length,size%48||48);
  const game=last.games.at(-1);
  assert.equal(measure('profile',()=>gameBySlug(db,game.slug)).id,game.id);
  if(process.argv.includes('--samples')){
    const {DatabaseSync}=await import('node:sqlite');
    const times={first:[],profile:[],last:[]};
    // Fresh application projection and SQLite connection for every sample.
    // The OS file cache is intentionally left alone.
    for(let i=0;i<100;i++){
      const connection=new DatabaseSync(join(data,'arena.sqlite'),{readOnly:true});
      try{
        connection.prepare('SELECT count(*) FROM sqlite_schema').get();
        function sample(key,read,expected){
          const start=performance.now();
          const value=read();
          times[key].push(performance.now()-start);
          assert.deepEqual(value,expected);
        }
        sample('first',()=>catalogPage(connection,1),first);
        sample('profile',()=>gameBySlug(connection,game.slug).id,game.id);
        sample('last',()=>catalogPage(connection,Number.MAX_SAFE_INTEGER),last);
      }finally{connection.close();}
    }
    for(const [label,values] of Object.entries(times)){
      values.sort((a,b)=>a-b);
      const ms=n=>Number(values[n-1].toFixed(3));
      console.log(JSON.stringify({size,label,samples:100,p50:ms(50),p95:ms(95),p99:ms(99)}));
    }
  }
  db.prepare('UPDATE games SET cover_id=? WHERE id=?').run('changed',first.games[0].id);
  assert.equal(measure('edit',()=>catalogPage(db,1)).games[0].cover_id,'changed');
}finally{
  db?.close();
  rmSync(data,{recursive:true,force:true});
}
