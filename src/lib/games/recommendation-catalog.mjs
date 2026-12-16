import { translationHash } from "./openai.mjs";
import { translationEnabled } from "./enrichment.mjs";
import { gameSlugs } from "./profiles.mjs";
import { normalizePlatform } from "./recommendations.mjs";
const parse = (x) => {
  try {
    return JSON.parse(x || "{}");
  } catch {
    return {};
  }
};
const cache = new WeakMap();
export function recommendationCatalog(db) {
  const generation = db
    .prepare("SELECT generation FROM html_invalidation WHERE id=1")
    .get()?.generation;
  const previous = cache.get(db);
  if (
    previous &&
    previous.generation === generation &&
    previous.until > Date.now()
  )
    return previous.games;
  const rows = db
    .prepare(
      `SELECT g.id,g.igdb_id,g.name,g.cover_id,g.metadata,p.value profile,t.value translation,b.value duration,pr.value price FROM games g LEFT JOIN settings p ON p.key='game_profile:'||g.id LEFT JOIN settings t ON t.key='game_tr:'||g.id LEFT JOIN settings b ON b.key='game_time_to_beat:'||g.id LEFT JOIN settings pr ON pr.key='game_price:'||g.id ORDER BY g.id`,
    )
    .all();
  const slugs = gameSlugs(rows),
    managed = new Map();
  for (const r of db
    .prepare(
      "SELECT game_id,platform,period,state,kind,hidden FROM game_releases",
    )
    .all()) {
    const list = managed.get(r.game_id) || [];
    list.push(r);
    managed.set(r.game_id, list);
  }
  const translated = translationEnabled(db);
  const games = rows.flatMap((row) => {
    const source = parse(row.metadata),
      tr = parse(row.translation);
    const p = parse(row.profile),
      m = { ...parse(row.metadata), ...p.metadata };
    if (
      m.parentId ||
      m.versionParent ||
      ["DLC / Addon", "Expansion", "Bundle", "Pack"].includes(m.type) ||
      p.recommendation?.excluded
    )
      return [];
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
      if (r.state === "delayed" && date <= Date.now()) continue;
      releases.push({
        platform: normalizePlatform(r.platform),
        date,
        early: r.kind === "early",
      });
    }
    const price = Object.hasOwn(p, "price") ? p.price : parse(row.price),
      estimate = parse(row.duration).estimate;
    return [
      {
        id: row.id,
        name: p.name || row.name,
        href: "/oyun/" + slugs.get(row.id),
        image:
          p.cover ||
          (row.cover_id
            ? "https://images.igdb.com/igdb/image/upload/t_cover_big/" +
              row.cover_id +
              ".jpg"
            : ""),
        summary:
          p.summary ||
          (translated &&
          tr.done &&
          tr.hash ===
            translationHash({
              name: row.name,
              summary: source.summary,
              storyline: source.storyline,
            })
            ? tr.summary
            : "") ||
          "",
        genres: m.genres || [],
        traits: [...(m.genres || []), ...(m.themes || [])],
        modes: m.gameModes || [],
        languages: m.turkishSupport || [],
        series: m.franchises || [],
        releases,
        free:
          price?.free === true &&
          (!!p.price || Date.now() - Number(price.at) < 7 * 86400000),
        hours: estimate?.count > 0 ? estimate.main / 3600 : 0,
        score: Number(m.userScore || m.criticScore || 0),
      },
    ];
  });
  cache.set(db, { generation, until: Date.now() + 30000, games });
  return games;
}
