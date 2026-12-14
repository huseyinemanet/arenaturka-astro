import test from 'node:test';
import assert from 'node:assert/strict';
import {cloudflareTurnstileConfigured,cloudflareTurnstileSiteKey,verifyTurnstile} from '../src/lib/cloudflare-services.mjs';

test('Turnstile is enabled only when both widget keys are configured',()=>{
 assert.equal(cloudflareTurnstileConfigured({CF_TURNSTILE_SITE_KEY:'site'}),false);
 assert.equal(cloudflareTurnstileConfigured({CF_TURNSTILE_SECRET_KEY:'secret'}),false);
 assert.equal(cloudflareTurnstileConfigured({CF_TURNSTILE_SITE_KEY:'site',CF_TURNSTILE_SECRET_KEY:'secret'}),true);
 assert.equal(cloudflareTurnstileSiteKey({CF_TURNSTILE_SITE_KEY:'site'}),'');
 assert.equal(cloudflareTurnstileSiteKey({CF_TURNSTILE_SITE_KEY:'site',CF_TURNSTILE_SECRET_KEY:'secret'}),'site');
});

test('Turnstile verification requires the expected hostname and comment action',async t=>{
 const originalFetch=globalThis.fetch,calls=[];t.after(()=>{globalThis.fetch=originalFetch;});
 globalThis.fetch=async(url,options)=>{calls.push({url:String(url),options});return Response.json({success:true,hostname:'arenaturka.com',action:'comment'});};
 assert.equal(await verifyTurnstile('valid-token',{secret:'server-secret',remoteIp:'192.0.2.1'}),true);
 assert.equal(calls[0].url,'https://challenges.cloudflare.com/turnstile/v0/siteverify');
 assert.equal(calls[0].options.body.get('secret'),'server-secret');
 assert.equal(calls[0].options.body.get('remoteip'),'192.0.2.1');
 globalThis.fetch=async()=>Response.json({success:true,hostname:'evil.example',action:'comment'});
 assert.equal(await verifyTurnstile('valid-token',{secret:'server-secret'}),false);
 globalThis.fetch=async()=>Response.json({success:true,hostname:'arenaturka.com',action:'login'});
 assert.equal(await verifyTurnstile('valid-token',{secret:'server-secret'}),false);
 assert.equal(await verifyTurnstile('',{secret:'server-secret'}),false);
});
