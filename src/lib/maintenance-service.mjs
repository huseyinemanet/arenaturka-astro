import {db} from './db.mjs';
import {createMaintenance} from './maintenance.mjs';
export const maintenance=createMaintenance({db});
