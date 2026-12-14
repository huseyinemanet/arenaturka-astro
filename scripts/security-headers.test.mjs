import test from 'node:test';
import assert from 'node:assert/strict';
import {CSP_POLICY,securityHeaders,acceptSecurityReport,securityReportCounts} from '../src/lib/security-headers.mjs';
test('CSP starts in report-only and private reports retain directive counts only',async()=>{
 const response=securityHeaders(new Response(''));
 assert(response.headers.has('Content-Security-Policy-Report-Only'));assert(!response.headers.has('Content-Security-Policy'));
 for(const directive of ['script-src','connect-src','frame-src'])assert.match(CSP_POLICY,new RegExp(`${directive}[^;]*https://challenges\\.cloudflare\\.com`));
 assert.equal(response.headers.get('Permissions-Policy'),'camera=(), microphone=(), geolocation=()');
 const request=new Request('https://arenaturka.com/api/security-report',{method:'POST',body:JSON.stringify({'csp-report':{'effective-directive':'script-src-elem','document-uri':'https://arenaturka.com/parola-sifirla?token=secret','script-sample':'private'}})});
 assert.equal((await acceptSecurityReport(request)).status,204);
 assert.deepEqual(securityReportCounts(),{'script-src-elem':1});
 const tooLarge=new Request(request.url,{method:'POST',body:'x'.repeat(16385)});
 assert.equal((await acceptSecurityReport(tooLarge)).status,413);
});
