import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
const [labelsPath,runPath,output]=process.argv.slice(2);
if(!output)throw Error('Usage: node scripts/summarize-game-discovery-independent.mjs FROZEN_LABELS RUN_JSON SUMMARY_JSON');
const bytes=readFileSync(labelsPath),registration=JSON.parse(bytes),run=JSON.parse(readFileSync(runPath));
assert.equal(createHash('sha256').update(bytes).digest('hex'),run.preRegistrationHash);
assert.equal(registration.engineSourceHash,run.engineSourceHash);assert.equal(run.visibility,0);
assert.equal((run.replayMisses||[]).length,0,'Incomplete replay cannot be scored');
const gold=new Map(registration.articles.map(r=>[r.id,r]));assert.equal(run.results.length,gold.size);assert.equal(new Set(run.results.map(r=>r.id)).size,gold.size);
const blank=()=>({n:0,eligible:0,providerResolved:0,correct:0,wrong:0,missed:0,unnecessary:0,correctAbstention:0,unscorableCard:0,apiTouching:0,apiAllocated:0});
const categories=Object.fromEntries(['single','dlc','update','sequel','comparison','industry'].map(k=>[k,blank()]));const total=blank();
const results=run.results.map(r=>{
 const expected=gold.get(r.id);assert(expected);assert.deepEqual(r.expected.expectedIds,expected.expectedIds);assert.equal(r.expected.eligible,expected.eligible);assert.equal(r.expected.category,expected.category);
 const category=categories[expected.category];let assessment;
 if(!r.igdbId)assessment=expected.eligible?'missed':'correctAbstention';
 else if(!expected.eligible)assessment='unnecessary';
 else if(!expected.expectedIds.length)assessment='unscorableCard';
 else assessment=expected.expectedIds.includes(r.igdbId)?'correct':'wrong';
 for(const c of [category,total]){c.n++;c.eligible+=Number(expected.eligible);c.providerResolved+=Number(expected.eligible&&expected.expectedIds.length>0);c[assessment]++;}
 return {id:r.id,title:r.title,category:expected.category,expectedName:expected.expectedName,expectedIds:expected.expectedIds,identityResolution:expected.identityResolution,actual:r.actual,actualId:r.igdbId,assessment,state:r.state,candidates:r.candidates,evidence:r.evidence};
});
assert.equal(run.requestTrace.length,run.requests);let commonRequests=0;
for(const request of run.requestTrace){
 const cats=[...new Set(request.postIds.map(id=>{assert(gold.has(id));return gold.get(id).category;}))];
 assert.deepEqual([...request.categories].sort(),[...cats].sort());
 if(!cats.length){commonRequests++;continue;}
 for(const key of cats){categories[key].apiTouching++;categories[key].apiAllocated+=1/cats.length;}
}
for(const c of Object.values(categories)){
 c.coverage=c.eligible?c.correct/c.eligible:null;
 c.precision=c.correct+c.wrong+c.unnecessary?c.correct/(c.correct+c.wrong+c.unnecessary):null;
 assert.equal(c.n,c.correct+c.wrong+c.missed+c.unnecessary+c.correctAbstention+c.unscorableCard);
}
assert(Math.abs(Object.values(categories).reduce((n,c)=>n+c.apiAllocated,0)+commonRequests-run.requests)<1e-8);
total.apiTouching=run.requests;total.apiAllocated=run.requests;
total.coverage=total.correct/total.eligible;total.resolvableCoverage=total.correct/total.providerResolved;total.precision=total.correct/(total.correct+total.wrong+total.unnecessary);total.falsePositives=total.wrong+total.unnecessary;
const report={seedGames:run.seedGames||0,seedHash:run.seedHash||null,earlyPrune:!!run.earlyPrune,detectorSourceHash:run.detectorSourceHash||run.engineSourceHash,measurement:run.measurement||'real-igdb',actualHttpRequests:run.measurement==='recorded-response-replay'?0:run.requests,exactFallback:run.exactFallback,registrationHash:run.preRegistrationHash,engineSourceHash:run.engineSourceHash,sourceCommit:registration.sourceCommit,started:run.started,seconds:run.seconds,requests:run.requests,commonRequests,errors:run.errors,limited:run.limited,visibility:run.visibility,catalogGames:run.catalog.length,total,categories,results};
writeFileSync(output,JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify({total,categories,requests:run.requests,commonRequests},null,2));
