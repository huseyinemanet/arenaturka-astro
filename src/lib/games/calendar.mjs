import {calendarIndex,filterOptions,searchKey,sidebarGroups} from './calendar-index.mjs';
import { sidebarIds } from './calendar-summary.mjs';
import { publicGameSlugs } from './profiles.mjs';
import { publicProjection } from './projection-cache.mjs';
import { genres, modes } from './taxonomy.mjs';
import { iso, shift, today, label, platforms, months, root, config, validPeriod } from './releases.mjs';
export { langs } from './releases.mjs';
export const ranges = {
  today: 'Bugün',
  week: 'Bu hafta',
  month: 'Bu ay',
  soon: 'Yakında',
  recent: 'Yeni çıkanlar',
  unknown: 'Tarihi belirsiz',
  year: 'Yıl',
};
// Cache public projections only. All member filters are applied after this read.
function projectedReleases(db, where = '', args = []) {
  // Warm the small slug projection outside the read snapshot. The second read
  // below checks its revision inside the same snapshot as the release rows.
  publicGameSlugs(db);
  const items = publicProjection(db, 'calendar', JSON.stringify([where,args]), () => {
    return readReleases(db,where,args);
  });
  return items;
}
function readReleases(db,where,args){
  const rows = db
    .prepare(
      `SELECT r.id,r.game_id,r.platform,r.period,r.kind,r.state,r.pinned,r.region,g.name,g.cover_id,
 coalesce(json_extract(p.value,'$.name'),g.name) title,json_extract(p.value,'$.cover') cover,
 json_extract(coalesce(p.value,'{}'),'$.price.free') manual,json_extract(price.value,'$.free') free,
 json_extract(g.metadata,'$.genres') genres,json_extract(g.metadata,'$.gameModes') modes,json_extract(g.metadata,'$.turkishSupport') tr,
 json_extract(p.value,'$.metadata') edits,
 (SELECT COUNT(*) FROM game_follows WHERE game_id=g.id) followers,
 (SELECT round(avg(score)*20) FROM game_expectations WHERE game_id=g.id) score,
 (SELECT COUNT(*) FROM post_games WHERE game_id=g.id) articles
 FROM game_releases r JOIN games g ON g.id=r.game_id
 LEFT JOIN settings p ON p.key='game_profile:'||g.id LEFT JOIN settings price ON price.key='game_price:'||g.id
 WHERE r.hidden=0 AND r.state<>'canceled' ${where} ORDER BY r.period,r.pinned DESC,g.name,r.id`,
    )
    .iterate(...args);
  const slugs = publicGameSlugs(db);
  const items = Array.from(rows, (r) => {
    const edits = JSON.parse(r.edits || '{}');
    const tags = edits.genres || JSON.parse(r.genres || '[]');
    return {
      ...r,
      title: r.title || r.name,
      href: '/oyun/' + slugs.get(r.game_id),
      image:
        r.cover ||
        (r.cover_id ? 'https://images.igdb.com/igdb/image/upload/t_cover_big/' + r.cover_id + '.jpg' : ''),
      genres: tags.map((t) => genres[t] || t),
      modes: (edits.gameModes || JSON.parse(r.modes || '[]')).map((t) => modes[t] || t),
      tr: edits.turkishSupport || JSON.parse(r.tr || '[]'),
      free: r.manual ?? r.free,
    };
  });
  return items;
}
const defaultGroups=new WeakMap();
export function releaseList(db, where = '', args = []) {
  return projectedReleases(db,where,args).slice();
}
export const monday = (d) => shift(d, -((new Date(d).getUTCDay() + 6) % 7));
export const monthShift = (d, n) => iso(Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1 + n, 1));
export const monthPath = (d) => root + '/' + d.slice(0, 4) + '/' + months[+d.slice(5, 7) - 1];
function windowRows(db,anchor,start,end,range) {
  // Include the mini month grid and the week strip. Year/month precision
  // dates precede the first full ISO date in lexical order.
  const grid=monday(anchor.slice(0,7)+'-01');
  const from=range==='year'?start.slice(0,4):range==='month'?start.slice(0,7):start;
  const to=shift(grid,42);
  return projectedReleases(db,
    'AND ((r.period>=? AND r.period<?) OR (r.period>=? AND r.period<?))',
    [from,end,grid,to]);
}

// SSR uses bounded card details. Other consumers retain the full list contract.
export function calendarSlice(sorted,q,anchor,range,now,section,personal){
  const activeIndex=sorted.findIndex(r=>r.period.length===10 && r.period>=now);
  const initial=range==='month' && anchor.slice(0,7)===now.slice(0,7) && !q.has('tarih') && !section && activeIndex>0?activeIndex:0;
  const requested=Number(q.get('sayfa'));
  const offset=q.has('sayfa') && Number.isSafeInteger(requested) && requested>=0 && requested<sorted.length
    ?requested:q.has('tarih') && range==='month'
      ?Math.max(0,sorted.findIndex(r=>r.period.length===10 && r.period>=anchor)):initial;
  const pageSize=personal || (offset>0 && q.has('sayfa'))?60:24;
  return {offset,pageSize,pageRows:sorted.slice(offset,offset+pageSize)};
}
/** @param {boolean|'cards'} [page] */
export function calendar(db, url, path = '', member = 0, page = false) {
  return readCalendar(db,url,path,member,page,undefined);
}
function readCalendar(db,url,path,member,page,prepared) {
  const q = url.searchParams,
    now = today(),
    [section, month, ...extra] = path.split('/');
  const year = /^(19|20)\d\d$/.test(section),
    platform = Object.hasOwn(platforms, section) ? platforms[section] : '';
  if (
    extra.length ||
    (month && (!year || !months.includes(month))) ||
    (section && !year && !platform && !['turkce', 'ertelenenler'].includes(section))
  )
    return null;
  const focus = year
    ? section + '-' + (month ? String(months.indexOf(month) + 1).padStart(2, '0') : '01') + '-01'
    : now;
  const date = q.get('tarih') || '';
  const anchor = date.length === 10 && validPeriod(date) ? date : focus;
  const range = Object.hasOwn(ranges, q.get('donem')) ? q.get('donem') : year && !month ? 'year' : 'month';
  const start =
    {
      week: monday(anchor),
      month: anchor.slice(0, 7) + '-01',
      recent: shift(now, -29),
      year: anchor.slice(0, 4) + '-01-01',
      today: now,
      soon: now,
    }[range] || anchor;
  const end =
    range === 'year'
      ? monthShift(start, 12)
      : range === 'month'
        ? monthShift(start, 1)
        : shift(start, { week: 7, recent: 30, soon: 90 }[range] || 1);
  const selected = (k) =>
    q
      .getAll(k)
      .filter((v) => v.length < 100 && !Object.hasOwn(Object.prototype, v))
      .slice(0, 50);
  const filters = {
    platform: platform
      ? [platform]
      : selected('platform')
          .flatMap((value) => value.split('|'))
          .filter(Boolean),
    tur: selected('tur'),
    dil: section === 'turkce' ? ['tr'] : selected('dil'),
    mod: selected('mod'),
    tip: selected('tip'),
  };
  const matches = (k, items) => !filters[k].length || filters[k].some((v) => items.includes(v));
  const search = (q.get('q') || '').trim().slice(0, 100).toLocaleLowerCase('tr-TR').replaceAll('ı', 'i');
  const shared=!member && !search && !q.has('ucretsiz') && Object.values(filters).every(values=>!values.length);
  const windowed=page && shared && section!=='ertelenenler' && range!=='unknown';
  const compact=page==='cards' && !windowed;
  // One shared lower bound covers the entire current year, the January
  // grid, recent releases and all future sidebar entries. Historical,
  // delayed, imprecise and personal views can require earlier records.
  const floor=String(Number(now.slice(0,4))-1);
  const from=!member && section!=='ertelenenler' && range!=='unknown' &&
    start.slice(0,4)>floor && anchor.slice(0,4)>floor ? floor : '';
  // Warm only public data, then recheck revisions inside a single snapshot.
  if(compact && !db.isTransaction){
    publicGameSlugs(db);
    filterOptions(db);
    const ready=calendarIndex(db,from);
    db.exec('BEGIN');
    try{
      const revision=db.prepare("SELECT revision FROM game_projection_revision WHERE domain='calendar'").get().revision;
      const result=readCalendar(db,url,path,member,page,ready.revision===revision?ready:undefined);
      db.exec('COMMIT');
      return result;
    }finally{if(db.isTransaction)db.exec('ROLLBACK');}
  }
  const index=compact?(prepared?.from===from?prepared:calendarIndex(db,from)):null;
  const follows = member
    ? new Set(
        db
          .prepare('SELECT game_id FROM game_follows WHERE member_id=?')
          .all(member)
          .map((r) => r.game_id),
      )
    : null;
  let summary;
  if(windowed){
    publicGameSlugs(db);
    filterOptions(db);
    summary=publicProjection(db,'calendar','sidebar:'+now,()=>{
      const [popular,featured]=sidebarIds(db,now);
      const rows=projectedReleases(db,'AND r.id IN (SELECT value FROM json_each(?))',[JSON.stringify([...popular,...featured])]);
      const byId=new Map(rows.map(r=>[r.id,r]));
      return {options:filterOptions(db),popular:popular.map(id=>byId.get(id)),featured:featured.map(id=>byId.get(id))};
    });
  }
  const all = index ? index.releases : windowed ? windowRows(db,anchor,start,end,range) : projectedReleases(db);
  let grouped=shared && !compact ? defaultGroups.get(all) : null;
  if(!grouped){
    const groups = new Map();
    for (const r of all) {
      const g=index?r.game:r;
      if((follows && !follows.has(r.game_id)) ||
        (search && !(index?g.search:searchKey(g.title)).includes(search)) ||
        (filters.platform.length && !filters.platform.includes(r.platform)) ||
        !matches('tur',g.genres) ||
        !matches('dil',g.tr.length?[...g.tr,'tr']:[]) ||
        !matches('mod',g.modes) ||
        (filters.tip.length?!filters.tip.includes(r.kind):['dlc','expansion'].includes(r.kind)) ||
        (q.has('ucretsiz') && !g.free))continue;
      const key = [r.game_id, r.period, r.kind, r.state].join('/');
      if (!groups.has(key)) groups.set(key, { ...r, ports: [] });
      const ports = groups.get(key).ports;
      if (!ports.includes(r.platform)) ports.push(r.platform);
    }
    const list = [...groups.values()];
    const counts = new Map();
    for (const r of list) counts.set(r.period, (counts.get(r.period) || 0) + 1);
    grouped={list,counts};
    if(shared && !compact)defaultGroups.set(all,grouped);
  }
  const {list,counts}=grouped;
  const visible = list.filter((r) =>
    section === 'ertelenenler'
      ? r.state === 'delayed'
      : range === 'unknown'
        ? r.period.length !== 10 && (!r.period || r.period.slice(0, 4) >= now.slice(0, 4))
        : r.period.length === 10
          ? r.period >= start && r.period < end && (range !== 'recent' || r.state === 'released')
          : range === 'month'
            ? r.period === start.slice(0, 7)
            : range === 'year' && r.period.startsWith(start.slice(0, 4)),
  );
  const sorted = visible.sort((a, b) => (a.period.length !== 10 ? 1 : 0) - (b.period.length !== 10 ? 1 : 0));
  if (range === 'recent') sorted.reverse();
  const nextPeriod=windowed && !sorted.length ? db.prepare(`SELECT period FROM game_releases
    WHERE period>=? AND length(period)=10 AND hidden=0 AND state<>'canceled'
      AND kind NOT IN ('dlc','expansion') ORDER BY period LIMIT 1`).get(end)?.period : null;
  if(index){
    const slice=calendarSlice(sorted,q,anchor,range,now,section,Boolean(member));
    const {popular,featured}=sidebarGroups(list,now);
    const ids=[...new Set([...popular,...featured,...slice.pageRows].map(r=>r.id))];
    // Never put member-specific IDs or arbitrary searches into shared cache keys.
    const rows=readReleases(db,'AND r.id IN (SELECT value FROM json_each(?))',[JSON.stringify(ids)]);
    const byId=new Map(rows.map(r=>[r.id,r]));
    const detail=r=>({...byId.get(r.id),ports:r.ports});
    summary={options:filterOptions(db),popular:popular.map(detail),featured:featured.map(detail),
      slice:{...slice,pageRows:slice.pageRows.map(detail)}};
    if(member){
      const tags=new Set(list.flatMap(r=>r.game.genres));
      const ports=new Set(list.map(r=>r.platform));
      const suggestions=new Map();
      const slugs=publicGameSlugs(db);
      for(const r of all){
        if(follows.has(r.game_id)||r.period<now||!ports.has(r.platform)||!r.game.genres.some(t=>tags.has(t)))continue;
        if(suggestions.size<5||suggestions.has(r.game_id))suggestions.set(r.game_id,
          {href:'/oyun/'+slugs.get(r.game_id),title:r.game.title,platform:r.platform});
      }
      summary.suggestions=[...suggestions.values()];
    }
  }
  const title =
    (year
      ? label(focus.slice(0, month ? 7 : 4)) + ' '
      : platform
        ? platform + ' '
        : section === 'turkce'
          ? 'Türkçe Destekli '
          : '') + 'Oyun Çıkış Takvimi';
  return {
    anchor,
    range,
    now,
    start,
    end,
    filters,
    ...summary,
    nextPeriod,
    counts: new Map(counts),
    list: list.slice(),
    all: index ? [] : all.slice(),
    sorted,
    title: section === 'ertelenenler' ? 'Ertelenen Oyunlar' : title,
    section,
  };
}
export function sitemapDates(db) {
  if (!config(db).visible) return [];
  const result = [];
  for (const { period } of db
    .prepare(
      "SELECT substr(period,1,7) period FROM game_releases WHERE hidden=0 AND state<>'canceled' AND length(period)=10 GROUP BY 1 HAVING count(distinct game_id)>=3",
    )
    .all())
    result.push(monthPath(period), root + '/' + period.slice(0, 4));
  for (const [key, name] of Object.entries(platforms))
    if (
      db
        .prepare(
          'SELECT count(distinct game_id) n FROM game_releases WHERE hidden=0 AND platform=? AND period>=? AND period<?',
        )
        .get(name, today().slice(0, 7), monthShift(today(), 1)).n >= 3
    )
      result.push(root + '/' + key);
  if (result.length) result.push(root);
  if (
    db.prepare("SELECT count(distinct game_id) n FROM game_releases WHERE hidden=0 AND state='delayed'").get().n >=
    3
  )
    result.push(root + '/ertelenenler');
  if (
    db
      .prepare(
        "SELECT count(distinct r.game_id) n FROM game_releases r JOIN games g ON r.game_id=g.id WHERE hidden=0 AND period>=? AND period<? AND json_array_length(g.metadata,'$.turkishSupport')>0",
      )
      .get(today().slice(0, 7), monthShift(today(), 1)).n >= 3
  )
    result.push(root + '/turkce');
  return [...new Set(result)];
}
