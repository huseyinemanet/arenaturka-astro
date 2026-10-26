import type {PostWithAuthor} from '../db-types';
import {all,stats,postSelect,setting} from '../db.mjs';

export function loadManagementDashboard(){
const s=stats(),recent=all<PostWithAuthor>(postSelect+" WHERE p.status='published' ORDER BY p.created_at DESC LIMIT 5");
const categories=all<{name:string,n:number}>('SELECT c.name,COUNT(p.id) n FROM categories c LEFT JOIN posts p ON p.category_id=c.id GROUP BY c.id ORDER BY n DESC LIMIT 5');
const months=all<{month:string,n:number}>("SELECT strftime('%Y-%m',created_at,'unixepoch') month,COUNT(*) n FROM posts WHERE status='published' GROUP BY month ORDER BY month DESC LIMIT 7").reverse();
const max=Math.max(...months.map(m=>m.n),1);
const report=JSON.parse(setting('import_report','{}'));
return {s,recent,categories,months,max,report};
}

