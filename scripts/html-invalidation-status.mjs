// Read-only operator inspection; does not migrate, consume or acknowledge events.
import {DatabaseSync} from 'node:sqlite';
import {resolve} from 'node:path';
import {createHtmlInvalidation} from '../src/lib/html-invalidation.mjs';
if(!process.env.DATA_DIR)throw new Error('Set DATA_DIR explicitly');
const db=new DatabaseSync(resolve(process.env.DATA_DIR,'arena.sqlite'),{readOnly:true});
try{db.exec('PRAGMA busy_timeout=0');console.log(JSON.stringify(createHtmlInvalidation(db).status(),null,2));}finally{db.close();}
