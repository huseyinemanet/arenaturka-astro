import test from 'node:test';
import assert from 'node:assert/strict';
import {ruleDetector,validateDetection} from '../src/lib/games/detection.mjs';
import {decodeGame,gameAliases,selectExact} from '../src/lib/games/igdb.mjs';
const row=(id,name,extra={})=>({id,name,url:'https://www.igdb.com/games/test-'+id,game_type:{type:'Main Game'},...extra});
const decide=(article,rows)=>validateDetection(ruleDetector.detect({category:'Oyun Haberleri',...article},rows.flatMap(r=>gameAliases(decodeGame(r)))));
test('rules4: lead identifies a related remake even when only original is catalogued',()=>{
 const old=row(1,'Romancing SaGa 2',{remakes:[{id:2,name:'Romancing SaGa 2: Revenge of the Seven'}]});
 assert.equal(decide({title:'Romancing SaGa 2 bir milyonu geçti',content:'Romancing SaGa 2: Revenge of the Seven bir milyonu geçti.',tags:['Romancing SaGa 2']},[old]).gameId,null);
 const generic=row(3,'Silver Palace',{remasters:[{id:4,name:'Silver Palace: New Dawn'}]});
 assert.equal(decide({title:'Silver Palace satış rekoru',content:'Silver Palace: New Dawn satış rekoru kırdı.',tags:['Silver Palace']},[generic]).gameId,null);
 assert.equal(decide({title:'Silver Palace satış rekoru',content:'Silver Palace satış rekoru kırdı.',tags:['Silver Palace']},[generic]).gameId,3);
});
test('rules4: missing relationship metadata still blocks a longer named lead identity',()=>{
 assert.equal(decide({title:'Silver Palace satış rekoru',content:'Studio, Silver Palace: New Dawn satışlarını açıkladı.',tags:['Silver Palace']},[row(3,'Silver Palace')]).gameId,null);
});
test('rules4: verified aliases combine title, lead and explicit context by identity',()=>{
 const r=row(386,'Final Fantasy XIV Online',{alternative_names:[{name:'FFXIV'},{name:'Final Fantasy XIV'}]});
 assert.equal(decide({title:'FFXIV yeni yama',content:'Final Fantasy XIV Online yeni yamayla güncellendi.',tags:['Final Fantasy XIV']},[r]).gameId,386);
 assert.equal(decide({title:'Project Zomboid yeni yama',content:'Project Zomboid yeni yamayla güncellendi.',tags:['#ProjectZomboid']},[row(3189,'Project Zomboid')]).gameId,3189);
 for(const name of ['Control','Rust','Inside','Stray'])assert.equal(decide({title:name+' yeni haber',content:name+' yeni haber',tags:['#'+name]},[row(6,name)]).gameId,null);
});
test('rules4: shared compact tags, conflicting aliases and sequel identities abstain',()=>{
 const rows=[row(1,'Star Field'),row(2,'Starfield')];
 assert.equal(decide({title:'Star Field yeni haber',content:'Star Field yeni haber',tags:['#StarField']},rows).gameId,null);
 assert.equal(decide({title:'Project Zomboid 2 geliyor',content:'Project Zomboid 2 devam oyunu.',tags:['#ProjectZomboid']},[row(3189,'Project Zomboid')]).gameId,null);
 assert.equal(selectExact([row(1,'Deadlock'),row(2,'Deadlock')],'Deadlock'),null);
});
test('rules4: explicit child never falls back to base; unknown paid expansion stays hidden',()=>{
 const base=row(1,'Silver Palace',{expansions:[{id:2,name:'Silver Palace: Winter'}]});
 const a={title:'Silver Palace yeni haber',content:'Silver Palace: Winter genişlemesi çıktı.',tags:['Silver Palace']};
 assert.equal(decide(a,[base]).gameId,null);
 assert.equal(decide({...a,content:'Silver Palace yeni ücretli ek paketi çıktı.'},[base]).gameId,null);
});

test('rules4: exact fallback query is bounded, escaped and still returns namesake ambiguity',async()=>{
 const {createIGDB}=await import('../src/lib/games/igdb.mjs');const requests=[];
 const api=createIGDB({clientId:'test',clientSecret:'test',fetcher:async(url,options)=>{requests.push(options);return {ok:true,status:200,json:async()=>requests.length===1?{access_token:'test',expires_in:3600}:[row(1,'Deadlock'),row(2,'Deadlock')]};}});
 await api.games('Deadlock');const rows=await api.games('Deadlock',{exact:true});
 assert.match(requests[1].body,/where name ~ "Deadlock"/);assert.match(requests[1].body,/limit 20;/);assert.equal(selectExact(rows,'Deadlock'),null);
 await api.games('x"; limit 500;',{exact:true});assert(requests[2].body.includes(JSON.stringify('x"; limit 500;')));
});

test('rules4: all 100 previously labelled articles reject wrong identities with fixed provider evidence',async()=>{
 const {readFileSync}=await import('node:fs');const fixture=JSON.parse(readFileSync(new URL('./fixtures/game-rules4-regressions.json',import.meta.url)));
 for(const c of fixture.cases){const result=decide(c.article,fixture.rows);assert(!result.gameId||c.expectedIds.includes(result.gameId),'Unexpected identity for article '+c.id+': '+result.gameId);}
});

test('rules4: a longer verified name of the SAME identity is not an unknown sequel',()=>{
 const r=row(119277,'Genshin Impact',{alternative_names:[{name:'Genshin'}]});
 assert.equal(decide({title:'Genshin Impact güncellemesi çıktı',content:'Genshin Impact güncellemesi çıktı.',tags:['Genshin Impact']},[r]).gameId,119277);
});

test('rules4: existing short numeric hashtag support is preserved',()=>{
 const r=row(1,'Grand Theft Auto VI',{alternative_names:[{name:'GTA 6'}]});
 assert.equal(decide({title:'GTA 6 yeni haber',content:'Grand Theft Auto VI yeni haber.',tags:['#GTA6']},[r]).gameId,1);
});

test('Short canonical names need independent long identity evidence, not a repeated acronym',()=>{
 const unrelated=row(124474,'LOL',{alternative_names:[{name:'Arukime DS'}]});
 for(const title of ['LoL en iyi performans ayarları','LoL 26.17 yama önizlemesi'])assert.equal(decide({title,content:'LoL yeni yama ve League of Legends oyuncuları.',category:'League of Legends',tags:['#LoL']},[unrelated]).gameId,null);
 const generic=row(9,'ABC',{alternative_names:[{name:'Another Board Challenge'}]});
 assert.equal(decide({title:'ABC yeni haber',content:'ABC yeni haber.',tags:['ABC']},[generic]).gameId,null);
 assert.equal(decide({title:'ABC yeni haber',content:'Another Board Challenge yeni haber.',tags:['ABC']},[generic]).gameId,9);
});

test('Failed holdout A: all three real LoL articles reject the unrelated LOL catalog record',async()=>{
 const {readFileSync}=await import('node:fs');const f=JSON.parse(readFileSync(new URL('./fixtures/game-rules4-short-names.json',import.meta.url)));
 for(const c of f.cases)assert.equal(decide(c.article,[f.row]).gameId,null,'article '+c.id);
});
