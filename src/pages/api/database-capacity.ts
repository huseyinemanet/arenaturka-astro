import {performanceSnapshot} from '../../lib/request-performance.mjs';
import {databaseWriteStatus} from '../../lib/database-admission.mjs';
import {errorLogStatus} from '../../lib/error-log.mjs';
import {db} from '../../lib/db.mjs';
export const GET=()=>Response.json({performance:performanceSnapshot(),writes:databaseWriteStatus(),errors:errorLogStatus(),busyTimeoutMs:db.prepare('PRAGMA busy_timeout').get().timeout},{headers:{'Cache-Control':'private, no-store'}});
