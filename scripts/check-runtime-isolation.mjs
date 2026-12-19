import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';

import {workers, localWorkers} from './runtime-roles.mjs';
const role = process.argv[2];
assert.equal(role, process.env.ARENA_ROLE || 'web');
const expected = localWorkers(process.env.ARENA_LAYOUT, role);
const processes = readdirSync('/proc').filter(id => /^\d+$/.test(id)).map(id => {
  try {
    return readFileSync('/proc/' + id + '/cmdline', 'utf8').split('\0');
  } catch {
    return [];
  }
});
// docker-init also lists its child's arguments.
const count = script => processes.filter(args =>
  /(^|\/)node$/.test(args[0]) && args.includes(script)).length;
for (const [name, script] of Object.entries(workers)) {
  assert.equal(count(script), Number(expected.includes(name)), name + ' process count');
}
assert.equal(count('dist/server/entry.mjs'), Number(role === 'web'));
if (role !== 'web') {
  assert.equal(process.env.ARENA_SCHEMA_PREPARED, '1');
  const forbidden = {
    seo: /^(SMTP_|MEMBER_|IGDB_|OPENAI_|IYZICO_|INDEXNOW_)/,
    background: /^(SMTP_|MEMBER_|GA4_|IYZICO_)/,
    mail: /^(GA4_|IGDB_|OPENAI_|IYZICO_|INDEXNOW_)/,
    payment: /^(SMTP_|GA4_|IGDB_|OPENAI_|INDEXNOW_)/,
  };
  for (const key of Object.keys(process.env)) {
    if (!process.env[key]) continue;
    assert(!/^(GOOGLE_|CLOUDINARY_|R2_|CF_)/.test(key) && !forbidden[role].test(key));
  }
} else {
  assert.notEqual(process.env.ARENA_LAYOUT, 'all');
  if (!expected.includes('mail')) assert(!Object.keys(process.env).some(k => k.startsWith('SMTP_') && process.env[k]));
  if (!expected.includes('background')) {
    assert(!existsSync('/run/secrets/openai_api_key'));
    assert(!process.env.IGDB_CLIENT_ID && !process.env.IGDB_CLIENT_SECRET);
  }
}
console.log('PASS process isolation for ' + role);
