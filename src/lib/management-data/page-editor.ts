import type {PageRow} from '../db-types';
import {one} from '../db.mjs';

export function loadEditablePage(id:number){return one<PageRow & {version:number}>("SELECT p.*,v.version FROM pages p JOIN content_versions v ON v.kind='page' AND v.entity_id=p.id WHERE p.status!='trash' AND p.id=?",id);}

