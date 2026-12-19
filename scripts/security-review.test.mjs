import test from 'node:test';
import assert from 'node:assert/strict';
import {securityReview} from '../src/lib/security-review.mjs';

const now=Date.now();
const report=(...findings)=>({
 checkedAt:new Date(now).toISOString(), counts:{total:0},
 os:{HIGH:findings.length,CRITICAL:0},
 osReview:{os:{Family:'debian',Name:'12.15'},components:{homed:false},findings}
});
const entry={VulnerabilityID:'CVE-2026-16742',PkgName:'libudev1',Severity:'HIGH'};

test('one exposure can affect two packages and is reevaluated when components change',()=>{
 const audit=report(entry,{...entry,PkgName:'libsystemd0'});
 const review=securityReview(audit);
 assert.equal(review.high,2);
 assert.equal(review.findings.length,1);
 assert.equal(review.findings[0].label,'Bileşen yok');
 audit.osReview.components.homed=true;
 assert.equal(securityReview(audit).attention,true);
});

test('only the reviewed Debian zlib build gets the MiniZip qualification and patches take priority',()=>{
 const item={VulnerabilityID:'CVE-2023-45853',PkgName:'zlib1g',InstalledVersion:'1:1.2.13.dfsg-1+deb12u1',Severity:'CRITICAL'};
 const audit=report(item);
 audit.os={HIGH:0,CRITICAL:1};
 assert.equal(securityReview(audit).findings[0].label,'Kapsam dışı');
 assert.equal(securityReview(report({...item,InstalledVersion:'new'})).attention,true);
 assert.equal(securityReview(report({...item,FixedVersion:'new'})).findings[0].label,'Yama mevcut');
 audit.osReview.os.Name='13';
 assert.equal(securityReview(audit).attention,true);
});

test('new findings and indirect npm dependencies need review, stale or partial scans stay unknown',()=>{
 const audit=report({...entry,VulnerabilityID:'CVE-new'});
 assert.equal(securityReview(audit).attention,true);
 assert.equal(securityReview({...report(),counts:{total:1},vulnerabilities:{indirect:{}}}).attention,true);
 assert.equal(securityReview(audit,now+86400001),null);
 assert.equal(securityReview({...audit,failed:true}),null);
 assert.equal(securityReview({...audit,os:{HIGH:0,CRITICAL:0}}),null);
 assert.equal(securityReview(undefined),null);
});
