import test from 'node:test';
import assert from 'node:assert/strict';
import {discoveryQueries,ruleDetector,validateDetection} from '../src/lib/games/detection.mjs';
import {decodeGame,gameAliases} from '../src/lib/games/igdb.mjs';
const decide=(title,name,extra={})=>validateDetection(ruleDetector.detect({title,content:`${name} oyuncuları için ayrıntılı rehber.`,category:'Oyun Haberleri',tags:[name],...extra},gameAliases(decodeGame({id:1,name,url:'https://www.igdb.com/games/example',game_type:{type:'Main Game'}}))));
test('rules5: title names outrank generic tags in an empty catalog',()=>{
 for(const name of ['ARC Raiders','Apex Legends','Dota 2']){
 const q=discoveryQueries({title:name+' yeni güncellemesi çıktı',content:name+' oyuncuları için yeni güncelleme.',tags:['#Rehber','#Optimizasyon','#Performans','#fps'],category:'Oyun Haberleri'});
 assert.equal(q[0],name);assert(q.length<=4);
 }
});
test('rules5: operation tails do not become identity extensions',()=>{
 for(const [name,tail] of [['Yakuza 0','Hileleri'],['Battlefield 6','Helikopter Kullanma Rehberi'],['Apex Legends','Sistem Gereksinimleri'],['Dota 2','Nasıl Yapılır']]){
 assert.equal(discoveryQueries({title:name+' '+tail,tags:[],category:'Oyun Haberleri'})[0],name);
 assert.equal(decide(name+' '+tail,name).gameId,1);
 }
});
test('rules5: real subtitles and sequel numbers remain intact',()=>{
 for(const title of ['Silver Palace: New Dawn','Silver Palace 2 Hileleri','Silver Palace Remastered Sistem Gereksinimleri','Silver Palace: Winter Rehberi'])assert.equal(decide(title,'Silver Palace').gameId,null,title);
 assert.equal(discoveryQueries({title:'Silver Palace: New Dawn Sistem Gereksinimleri'})[0],'Silver Palace: New Dawn');
});
test('rules5: operation conjunctions do not imply multiple games',()=>{
 assert.equal(decide('Battlefield 6 Ses ve Görüntü Ayarları','Battlefield 6').gameId,1);
 assert.equal(decide('Battlefield 6 ve Apex Legends karşılaştırması','Battlefield 6').gameId,null);
 assert.equal(decide('Battlefield 6 ve Unknown Kingdom geliyor','Battlefield 6').gameId,null);
});
test('rules5: title corroborated names in lead survive a long editorial heading',()=>{
 const queries=discoveryQueries({title:'ARC Raiders Donma Sorunu Çözüm Yolları Rehberi',content:'Giriş. ARC Raiders oyuncuları bu sorunu bildiriyor.',category:'Oyun Haberleri',tags:['#TeknikDestek','#Hata']});
 assert(queries.includes('ARC Raiders'));
});
test('rules5 experiment: non-game pruning retains game cues and catalog evidence',async()=>{
 const {pruneNonGameQueries}=await import('./lib/game-discovery-experiments.mjs');
 const result={queries:['Example'],candidates:[]};
 assert.deepEqual(pruneNonGameQueries({title:'Yeni telefon duyuruldu',category:'Donanım',content:'Telefon özellikleri.'},result).queries,[]);
 for(const a of [{title:'Example oyun performansı',category:'Donanım',content:''},{title:'Example yeni yama',category:'Oyun Haberleri',content:''}])assert.equal(pruneNonGameQueries(a,result),result);
 const evidence={...result,candidates:[{gameId:1}]};assert.equal(pruneNonGameQueries({title:'Example',category:'Dizi',content:''},evidence),evidence);
});
test('rules5: real development articles keep main-game queries ahead of unrelated tags',async()=>{
 const {readFileSync}=await import('node:fs');const cases=JSON.parse(readFileSync(new URL('./fixtures/game-rules5-candidates.json',import.meta.url)));
 for(const c of cases){const queries=discoveryQueries(c.article);assert.equal(queries[0].toLowerCase(),c.expectedName.toLowerCase(),'article '+c.id);}
});
test('rules5: stripping an operation must not hide a following second game',()=>{
 assert.equal(decide('Yakuza 0 Hileleri ve Unknown Kingdom karşılaştırması','Yakuza 0').gameId,null);
 assert.equal(decide('Yakuza 0 Hileleri ve Unknown Kingdom','Yakuza 0').gameId,null);
});
