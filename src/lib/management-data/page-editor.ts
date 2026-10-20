import type {PageRow} from '../db-types';
import {one} from '../db.mjs';

export function loadEditablePage(id:number){return one<PageRow>("SELECT * FROM pages WHERE status!='trash' AND id=?",id);}

