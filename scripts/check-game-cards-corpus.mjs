import {DatabaseSync} from 'node:sqlite';
import {readFileSync,writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {ruleDetector,validateDetection,normalize} from '../src/lib/games/detection.mjs';
const path=process.argv[2];if(!path)throw new Error('Usage: node scripts/check-game-cards-corpus.mjs READ_ONLY_DATABASE [REPORT_JSON]');
const fixture=JSON.parse(readFileSync(new URL('./fixtures/game-cards-corpus.json',import.meta.url),'utf8'));
const names=[...new Set([...Object.values(fixture.labels).filter(Boolean),...fixture.additionalGames])];
const aliases=names.flatMap((name,i)=>[name,...(fixture.aliases[name]||[])].map(alias=>({game_id:i+1,normalized:normalize(alias)})));
const db=new DatabaseSync(path,{readOnly:true});const results=[];
try{for(const [id,expected] of Object.entries(fixture.labels)){
 const article=db.prepare('SELECT p.id,p.title,p.content,p.excerpt,c.name category FROM posts p JOIN categories c ON c.id=p.category_id WHERE p.id=?').get(Number(id));if(!article)throw new Error('Missing corpus article '+id);
 article.tags=db.prepare('SELECT t.name FROM post_tags pt JOIN tags t ON t.id=pt.tag_id WHERE pt.post_id=?').all(Number(id)).map(t=>t.name);
 const start=performance.now();const result=validateDetection(ruleDetector.detect(article,aliases));const ms=performance.now()-start;
 const actual=result.gameId?names[result.gameId-1]:null;results.push({id:Number(id),title:article.title,sha256:createHash('sha256').update(JSON.stringify(article)).digest('hex'),expected,actual,status:result.status,ms});
}}finally{db.close();}
const shown=results.filter(r=>r.actual),wrong=shown.filter(r=>r.actual!==r.expected),times=results.map(r=>r.ms).sort((a,b)=>a-b);
const report={fixtureOnly:true,total:results.length,shown:shown.length,wrong:wrong.length,precision:shown.length?(shown.length-wrong.length)/shown.length:null,coverage:shown.length/results.length,p95Ms:times[Math.floor(times.length*.95)],results};
if(process.argv[3])writeFileSync(process.argv[3],JSON.stringify(report,null,2)+'\n');
console.log(JSON.stringify({...report,results:undefined,wrongMatches:wrong},null,2));
