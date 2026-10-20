import {one} from '../db.mjs';

export function loadErrorDeletionBoundary(){return one<{id:number|null}>('SELECT MAX(id) id FROM error_logs WHERE status<>404').id||0;}
