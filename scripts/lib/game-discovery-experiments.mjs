// Measurement-only experiment. Not imported by application workers.
import {normalize,articleText} from '../../src/lib/games/detection.mjs';
export function pruneNonGameQueries(article,result){
 const nonGame=/film|dizi|donanim|yazilim/.test(normalize(article.category));
 const gameCue=/oyun|oyuncu|game|gameplay|fps|rpg/i.test(article.title+' '+articleText(article.content).slice(0,600));
 return nonGame&&!gameCue&&!result.candidates.length?{...result,queries:[]}:result;
}
