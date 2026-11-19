import test from 'node:test';
import assert from 'node:assert/strict';
import {gameDetails,gameCompanies,storeLinks} from '../src/lib/game-card-presentation';
import {decodeGame} from '../src/lib/games/igdb.mjs';
test('Optional provider details preserve missing versus supported Turkish information',()=>{
 const decoded=decodeGame({id:1,name:'Test',url:'https://www.igdb.com/games/test',first_release_date:1761782400,language_supports:[{language:{locale:'tr-TR'},language_support_type:{name:'Interface'}},{language:{locale:'en-US'},language_support_type:{name:'Audio'}}],rating:85.2,rating_count:10,aggregated_rating:99,aggregated_rating_count:0});
 assert.deepEqual(decoded.metadata.turkishSupport,['Interface']);
 assert.deepEqual(decoded.metadata.userScore,{value:85,count:10});assert.deepEqual(decoded.metadata.criticScore,{value:99,count:0});
 assert.equal(gameDetails(decoded.metadata).find(x=>x.label==='Türkçe desteği')?.value,'Arayüz');
 assert.equal(gameDetails({}).find(x=>x.label==='Türkçe desteği')?.value,'Doğrulanmış bilgi yok');
 assert.equal(gameDetails({firstReleaseDate:1761782400}).find(x=>x.label==='İlk çıkış')?.value,'30 Ekim 2025');
 assert(!gameDetails({firstReleaseDate:NaN}).some(x=>x.label==='İlk çıkış'));
});
test('Company roles combine only for matching sets',()=>{
 assert.deepEqual(gameCompanies({developers:['Embark'],publishers:['Embark']}),[{label:'Geliştirici / Yayıncı',value:'Embark'}]);
 assert.equal(gameCompanies({developers:['A'],publishers:['B']}).length,2);
});
test('Stores accept product links, reject hostile or unrelated URLs and deduplicate',()=>{
 assert.deepEqual(storeLinks(['https://store.steampowered.com/app/123/Test/','https://store.steampowered.com/app/123/','https://store.steampowered.com.evil.test/app/123/','javascript:alert(1)','https://evil.test','https://user@store.steampowered.com/app/123/','http://store.steampowered.com/app/123/','https://store.steampowered.com/search/']),[{name:'Steam',url:'https://store.steampowered.com/app/123/Test/'}]);
 assert.equal(storeLinks(['https://store.playstation.com/en-us/concept/123','https://www.xbox.com/en-US/games/store/test/ABC','https://store.epicgames.com/en-US/p/test']).length,3);
});

test('IGDB portrait and square artwork is available for galleries without becoming a backdrop',()=>{
 const game=decodeGame({id:2,name:'Test',url:'https://www.igdb.com/games/test',
  artworks:[{image_id:'wide',width:1920,height:1080},{image_id:'portrait',width:800,height:1200},{image_id:'square',width:700,height:700}]});
 assert.deepEqual(game.metadata.artworks,['wide']);
 assert.deepEqual(game.metadata.galleryArtworks,['portrait','square']);
});
