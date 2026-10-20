import type {ErrorLogRow} from '../src/lib/db-types';
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
const dir=mkdtempSync(join(tmpdir(),'arena-error-middleware-'));process.env.DATA_DIR=dir;
const {withErrorLogging:onRequest,flushErrorLogs}=await import('../src/lib/error-log.mjs');
const {all,db}=await import('../src/lib/db.mjs');
const context=()=>({request:new Request('https://arenaturka.com/test?token=hidden'),url:new URL('https://arenaturka.com/test?token=hidden'),cookies:{get:()=>undefined},locals:{},redirect:(url,status)=>new Response(null,{status,headers:{Location:url}})});
test('middleware captures thrown errors and HTTP errors with request correlation',async()=>{
 let response=await onRequest(context() as any,async()=>{throw new Error('Example token=private');});
 assert.equal(response.status,500);assert.equal(response.headers.get('Cache-Control'),'private, no-store');
 await flushErrorLogs();let rows=all<ErrorLogRow>('SELECT * FROM error_logs');assert.equal(rows.length,1);assert.equal(rows[0].request_id,response.headers.get('X-Request-ID'));assert.ok(!rows[0].stack.includes('token=private'));
 response=await onRequest(context() as any,async()=>new Response('Missing',{status:404}));
 await flushErrorLogs();rows=all<ErrorLogRow>('SELECT * FROM error_logs');assert.equal(rows.length,2);assert.equal(rows[1].status,404);
 response=await onRequest(context() as any,async()=>new Response('OK'));assert.equal(response.status,200);assert.equal(all<ErrorLogRow>('SELECT * FROM error_logs').length,2);
});
test.after(()=>{db.close();rmSync(dir,{recursive:true,force:true});});
