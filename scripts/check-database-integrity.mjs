// Invoked by database-integrity.mjs in a short-lived, read-only process.
import {DatabaseSync} from 'node:sqlite';
const db = new DatabaseSync(process.argv[2], {readOnly:true});
try {
  const result = db.prepare('PRAGMA quick_check(1)').get();
  process.stdout.write(result.quick_check === 'ok' ? 'ok' : 'error');
} finally {
  db.close();
}
