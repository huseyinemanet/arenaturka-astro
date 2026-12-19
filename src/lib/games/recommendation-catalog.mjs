import { translationHash } from "./openai.mjs";
import { translationEnabled } from "./enrichment.mjs";
import { publicGameSlugs } from "./profiles.mjs";
import { normalizePlatform, recommendBoth } from "./recommendations.mjs";
const parse = (x) => {
  try {
    return JSON.parse(x || "{}");
  } catch {
    return {};
  }
};
const cache = new WeakMap();
export function recommendationCatalog(db) {
  return catalogSnapshot(db, games=>games);
}
function catalogSnapshot(db,read){
  const own=!db.isTransaction;
  if(own){
    publicGameSlugs(db);
    db.exec('BEGIN');
  }
  try{
    const generation=db.prepare("SELECT group_concat(revision,':') generation FROM (SELECT revision FROM game_projection_revision_work WHERE domain IN ('identity','recommendations') ORDER BY domain)").get().generation;
    const previous=own && cache.get(db);
    const entry=previous && previous.generation===generation && previous.until>Date.now()
      ?previous:buildCatalog(db,generation);
    const result=read(entry.games);
    if(own){
      db.exec('COMMIT');
      cache.set(db,entry);
    }
    return result;
  }finally{if(own && db.isTransaction)db.exec('ROLLBACK');}
}
function eligible(m,p){
  return !m.parentId && !m.versionParent &&
    !["DLC / Addon","Expansion","Bundle","Pack"].includes(m.type) && !p.recommendation?.excluded;
}
function image(row,p){
  return p.cover || (row.cover_id ? "https://images.igdb.com/igdb/image/upload/t_cover_big/"+row.cover_id+".jpg":"");
}
export function recommendationById(db,id){
  if(!Number.isSafeInteger(id))return null;
  const row=db.prepare(`SELECT g.id,g.name,g.cover_id,g.metadata,p.value profile
    FROM games g LEFT JOIN settings p ON p.key='game_profile:'||g.id WHERE g.id=?`).get(id);
  if(!row)return null;
  const p=parse(row.profile),m={...parse(row.metadata),...p.metadata};
  return eligible(m,p)?{id,name:p.name||row.name,image:image(row,p),traits:[...(m.genres||[]),...(m.themes||[])]}:null;
}
function buildCatalog(db,generation){
  const now = Date.now();
  let until = Infinity;
  const rows = db
    .prepare(
      `SELECT g.id,g.igdb_id,g.name,g.cover_id,g.metadata,p.value profile,b.value duration,pr.value price FROM games g LEFT JOIN settings p ON p.key='game_profile:'||g.id LEFT JOIN settings b ON b.key='game_time_to_beat:'||g.id LEFT JOIN settings pr ON pr.key='game_price:'||g.id ORDER BY g.id`,
    )
    .iterate();
  const slugs = publicGameSlugs(db),
    managed = new Map();
  for (const r of db
    .prepare(
      "SELECT game_id,platform,period,state,kind,hidden FROM game_releases",
    )
    .iterate()) {
    const list = managed.get(r.game_id) || [];
    list.push(r);
    managed.set(r.game_id, list);
  }

  const games = [];
  for (const row of rows) {
    const source=parse(row.metadata),p=parse(row.profile);
    const m=p.metadata?{...source,...p.metadata}:source;
    if(!eligible(m,p))continue;
    const slug=slugs.get(row.id);
    const overrides = managed.get(row.id) || [];
    const releases = (m.releaseDates || [])
      .filter(
        (r) =>
          Number.isFinite(r.date) &&
          ["worldwide", "europe", "turkey"].includes(r.region) &&
          ["Full Release", "Early Access"].includes(r.status) &&
          !overrides.some(
            (o) =>
              normalizePlatform(o.platform) === normalizePlatform(r.platform),
          ),
      )
      .map((r) => ({
        platform: normalizePlatform(r.platform),
        date: r.date * 1000,
        early: r.status === "Early Access",
      }));
    for (const r of overrides) {
      if (
        r.hidden ||
        r.state === "canceled" ||
        !/^\d{4}-\d{2}-\d{2}$/.test(r.period)
      )
        continue;
      const date = Date.parse(r.period + "T23:59:59Z");
      if (r.state === "delayed") {
        if (date <= now) continue;
        until = Math.min(until, date);
      }
      releases.push({
        platform: normalizePlatform(r.platform),
        date,
        early: r.kind === "early",
      });
    }
    const price = Object.hasOwn(p, "price") ? p.price : parse(row.price),
      estimate = parse(row.duration).estimate;
    const expires = Number(price?.at) + 7 * 86400000;
    if (!p.price && price?.free === true && expires > now) until = Math.min(until, expires);
    games.push({
      id: row.id,
      name: p.name || row.name,
      href: "/oyun/" + slug,
      image:image(row,p),
      summary:p.summary||"",
      genres: m.genres || [],
      traits: [...(m.genres || []), ...(m.themes || [])],
      modes: m.gameModes || [],
      languages: m.turkishSupport || [],
      series: m.franchises || [],
      releases,
      free:
        price?.free === true &&
        (!!p.price || expires > now),
      hours: estimate?.count > 0 ? estimate.main / 3600 : 0,
      score: Number(m.userScore || m.criticScore || 0),
    });
  }
  return {generation,until,games};
}

// Load long translations and validate their source hashes only for winners.
// These are copies made by rank(), never the shared catalog objects.
export function recommendationsFor(db,input,options={}){
  return catalogSnapshot(db,catalog=>{
    const result=recommendBoth(catalog,input,options);
    if(!translationEnabled(db))return result;
    const read=db.prepare(`SELECT g.name,g.metadata,t.value translation FROM games g
      JOIN settings t ON t.key='game_tr:'||g.id WHERE g.id=?`);
    for(const game of [...result.games,...result.upcoming]){
      if(game.summary)continue;
      const row=read.get(game.id);
      if(!row)continue;
      const tr=parse(row.translation), source=parse(row.metadata);
      if(tr.done && tr.hash===translationHash({name:row.name,summary:source.summary,storyline:source.storyline}))
        game.summary=tr.summary||"";
    }
    return result;
  });
}
