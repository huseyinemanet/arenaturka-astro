import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';

const role = process.argv[2];
assert(['web', 'seo'].includes(role));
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
assert.equal(count('scripts/opportunity-worker.mjs'), Number(role === 'seo'));
assert.equal(count('dist/server/entry.mjs'), Number(role === 'web'));
if (role === 'seo') {
  assert.equal(process.env.ARENA_SCHEMA_PREPARED, '1');
  assert(!Object.keys(process.env).some(key =>
    /^(SMTP_|MEMBER_|GOOGLE_|CLOUDINARY_|R2_|IGDB_|OPENAI_|IYZICO_|CF_|INDEXNOW_)/.test(key)));
} else {
  assert.equal(process.env.ARENA_LAYOUT, 'seo');
}
console.log('PASS process isolation for ' + role);
