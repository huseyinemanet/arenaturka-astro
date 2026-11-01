// Read-only corpus validation. No application DB import, migrations or visibility writes.
import {DatabaseSync} from 'node:sqlite';
import {readFileSync,writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {setTimeout as delay} from 'node:timers/promises';
import {createIGDB,selectExact,IGDB_FIELDS} from '../src/lib/games/igdb.mjs';
import {ruleDetector,validateDetection,normalize} from '../src/lib/games/detection.mjs';
const [database,output]=process.argv.slice(2);
if(!database||!output)throw Error('Usage: node --env-file=PRIVATE_ENV scripts/check-game-cards-igdb.mjs READ_ONLY_DATABASE REPORT_JSON');
if(!/^[a-zA-Z0-9]{20,100}$/.test(process.env.IGDB_CLIENT_SECRET||''))throw Error('Missing or invalid credential format');
const fixture=JSON.parse(readFileSync(new URL('./fixtures/game-cards-corpus.json',import.meta.url)));
const previous=JSON.parse(readFileSync(new URL('../docs/verification/game-cards-metrics.json',import.meta.url)));
const requests=[];const api=createIGDB({onRequest:status=>requests.push({status})});
const queries=[...new Set(['Grand Theft Auto VI','Red Dead Redemption 2','Counter-Strike 2',...Object.values(fixture.labels).filter(Boolean),...fixture.additionalGames])];
const catalog=[],searches=[],covers=[];
for(const query of queries){
 await delay(1050);
 let rows=await api.games(query);
 if(rows.tokenReady){await delay(1050);rows=await api.games(query);}
 const game=selectExact(rows,query);
 const exactMatchCount=rows.filter(r=>[r.name,...(r.alternative_names||[]).map(a=>a.name)].some(n=>normalize(n)===normalize(query))).length;
 searches.push({query,acceptedId:game?.id||null,exactMatchCount,outcome:game?'accepted':exactMatchCount>1?'ambiguous':'no_exact_match_in_first_20',returned:rows.map(r=>({id:r.id,name:r.name,exactMatch:[r.name,...(r.alternative_names||[]).map(a=>a.name)].some(n=>normalize(n)===normalize(query))}))});
 if(game&&!catalog.some(g=>g.id===game.id))catalog.push(game);
 console.log(JSON.stringify({query,acceptedId:game?.id||null}));
}
for(const name of queries.slice(0,3)){
 const game=catalog.find(g=>normalize(g.name)===normalize(name));
 if(!game?.coverId){covers.push({name,missing:true});continue;}
 const url=`https://images.igdb.com/igdb/image/upload/t_cover_big/${game.coverId}.jpg`;
 const r=await fetch(url,{signal:AbortSignal.timeout(10000)});const bytes=new Uint8Array(await r.arrayBuffer());
 covers.push({name,url,status:r.status,contentType:r.headers.get('content-type'),bytes:bytes.length,jpeg:bytes[0]===255&&bytes[1]===216});
}
const aliases=catalog.flatMap(g=>[g.name,...g.aliases].map(name=>({game_id:g.id,normalized:normalize(name)})));
const db=new DatabaseSync(database,{readOnly:true}),results=[];
try{for(const [id,expected] of Object.entries(fixture.labels)){
 const article=db.prepare('SELECT p.id,p.title,p.content,p.excerpt,c.name category FROM posts p JOIN categories c ON c.id=p.category_id WHERE p.id=?').get(Number(id));
 if(!article)throw Error('Missing corpus article '+id);
 article.tags=db.prepare('SELECT t.name FROM post_tags pt JOIN tags t ON t.id=pt.tag_id WHERE pt.post_id=?').all(Number(id)).map(t=>t.name);
 const hash=createHash('sha256').update(JSON.stringify(article)).digest('hex');
 const detected=ruleDetector.detect(article,aliases),decision=validateDetection(detected);
 const expectedId=searches.find(s=>s.query===expected)?.acceptedId||null;
 const actual=catalog.find(g=>g.id===decision.gameId);
 results.push({id:Number(id),title:article.title,sha256:hash,expected,expectedId,actual:actual?.name||null,actualId:actual?.id||null,correct:!!actual&&actual.id===expectedId,status:decision.status,reason:decision.reason,discoveryQueries:detected.queries});
}}finally{db.close();}
const shown=results.filter(r=>r.actualId),wrong=shown.filter(r=>!r.correct),eligible=results.filter(r=>r.expected),correct=shown.length-wrong.length;
const priorRows=previous.results||previous.corpus?.results||[];
const report={date:new Date().toISOString(),fixtureOnly:false,method:'Ground-truth-seeded real IGDB catalog; official and provider alternative names only. No fixture aliases. Not a cold-start discovery or independent holdout test.',fields:IGDB_FIELDS,total:results.length,eligible:eligible.length,shown:shown.length,correct,wrong:wrong.length,precision:shown.length?correct/shown.length:null,eligibleCoverage:correct/eligible.length,sampleCoverage:shown.length/results.length,eligibleMisses:eligible.filter(r=>!r.correct).length,statusCounts:Object.fromEntries(['matched','ambiguous','unmatched'].map(s=>[s,results.filter(r=>r.status===s).length])),requests:{total:requests.length,errors:requests.filter(r=>r.status!==200).length,rateLimited:requests.filter(r=>r.status===429).length,retries:0},priorHashComparisons:priorRows.length,changedArticles:priorRows.filter(p=>results.find(r=>r.id===p.id)?.sha256!==p.sha256).map(p=>p.id),catalog,searches,covers,results};
writeFileSync(output,JSON.stringify(report,null,2)+'\n');
console.log(JSON.stringify({...report,catalog:undefined,searches:undefined,results:undefined},null,2));
