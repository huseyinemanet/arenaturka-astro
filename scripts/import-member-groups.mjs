// Dry-run by default. --apply imports the reviewed snapshot atomically.
import {readFileSync} from 'node:fs';
import {db} from '../src/lib/db.mjs';
import {importMemberGroups} from '../src/lib/import-member-groups.mjs';
try{const file=process.argv[2];if(!file)throw new Error('Usage: node scripts/import-member-groups.mjs SNAPSHOT [--apply]');const source=JSON.parse(readFileSync(file==='--stdin'?0:file,'utf8'));console.log(JSON.stringify(importMemberGroups(source,{apply:process.argv.includes('--apply')})));}finally{db.close();}
