// Pure, deterministic matching. Missing facts never satisfy a required filter.
export const platformGroups = {
  PC: ["PC", "macOS", "Linux"],
  PlayStation: ["PS5", "PS4"],
  Xbox: ["Xbox Series X|S", "Xbox One"],
  Nintendo: ["Nintendo Switch 2", "Nintendo Switch"],
  Mobil: ["iOS", "Android"],
};
/** @type {Record<string,[string,string,string[]]>} */
export const experiences = {
  action: [
    "Biraz aksiyon istiyorum",
    "Hareket ve mücadele",
    ["Action", "Shooter", "Fighting", "Hack and slash/Beat em up"],
  ],
  story: [
    "Hikayeye dalmak istiyorum",
    "Karakterler ve anlatım",
    ["Drama", "Visual Novel", "Role-playing (RPG)"],
  ],
  explore: [
    "Keşfetmek istiyorum",
    "Yeni dünyalar ve gizem",
    ["Open world", "Adventure", "Mystery"],
  ],
  build: [
    "Bir şeyler inşa etmek istiyorum",
    "Üretim ve yönetim",
    ["Sandbox", "Business", "Simulator"],
  ],
  horror: [
    "Biraz korkmak istiyorum",
    "Korku ve gerilim",
    ["Horror", "Thriller"],
  ],
  think: [
    "Beynimi çalıştırmak istiyorum",
    "Bulmaca ve strateji",
    ["Puzzle", "Strategy", "Tactical", "Turn-based strategy (TBS)"],
  ],
};
export const normalizePlatform = (p) =>
  ({
    "PC (Microsoft Windows)": "PC",
    Windows: "PC",
    Mac: "macOS",
    MAC: "macOS",
    "PlayStation 5": "PS5",
    "PlayStation 4": "PS4",
    XONE: "Xbox One",
    "Series X|S": "Xbox Series X|S",
    Switch: "Nintendo Switch",
    Linux: "Linux",
  })[p] || p;
const list = (x) =>
  Array.isArray(x) ? x.filter((v) => typeof v === "string").slice(0, 50) : [];
export function cleanPreferences(input = {}) {
  const known = Object.values(platformGroups).flat();
  return {
    platforms: list(input.platforms).filter((x) => known.includes(x)),
    moods: list(input.moods).filter((x) => Object.hasOwn(experiences, x)),
    mode: [
      "Single player",
      "Co-operative",
      "Split screen",
      "Multiplayer",
    ].includes(input.mode)
      ? input.mode
      : "",
    languages: list(input.languages).filter((x) =>
      ["Interface", "Subtitles", "Audio"].includes(x),
    ),
    free: input.free === true,
    genre: typeof input.genre === "string" ? input.genre.slice(0, 60) : "",
    duration: ["evening", "weekend", "long"].includes(input.duration)
      ? input.duration
      : "",
    exclude: list(input.exclude).filter((x) =>
      ["Horror", "Multiplayer", "early"].includes(x),
    ),
    seed: Number.isSafeInteger(input.seed) ? input.seed : 0,
    traits: list(input.traits),
    hidden: Array.isArray(input.hidden)
      ? input.hidden.filter(Number.isSafeInteger).slice(-2000)
      : [],
    seen: Array.isArray(input.seen)
      ? input.seen.filter(Number.isSafeInteger).slice(-2000)
      : [],
  };
}
// A playable release on a selected platform excludes that game from
// upcoming results, even if it is also scheduled for another platform.
function rank(catalog,input,now,onlyUpcoming) {
  const p = cleanPreferences(input),
    seed = catalog.find((g) => g.id === p.seed),
    hidden = new Set(p.hidden),
    seen = new Set(p.seen);
  if (p.seed && !seed) return {current:[],future:[],seen};
  const current = [], future = [];
  for (const g of catalog) {
    if (hidden.has(g.id) || g.id === p.seed) continue;
    const playable=[],pending=[];
    for(const r of g.releases){
      if(p.platforms.length && !p.platforms.includes(r.platform))continue;
      if(r.date<=now)playable.push(r);
      else if(r.date>now)pending.push(r);
    }
    const upcoming=!playable.length;
    if(onlyUpcoming!==undefined && upcoming!==onlyUpcoming)continue;
    const releases=upcoming?pending:playable;
    if(!releases.length)continue;
    if (
      (p.mode && !g.modes.includes(p.mode)) ||
      p.languages.some((l) => !g.languages.includes(l)) ||
      (p.free && g.free !== true) ||
      (p.genre && !g.genres.includes(p.genre))
    )
      continue;
    if (
      p.exclude.some((x) =>
        x === "early"
          ? releases.every((r) => r.early)
          : g.traits.includes(x) || g.modes.includes(x),
      )
    )
      continue;
    if (
      p.duration &&
      (!g.hours ||
        (p.duration === "evening"
          ? g.hours > 5
          : p.duration === "weekend"
            ? g.hours > 15
            : g.hours < 30))
    )
      continue;
    const reasons = [],
      criteria = [];
    if (p.platforms.length)
      reasons.push(
        [...new Set(releases.map((r) => r.platform))].join(" / ") +
          " için " +
          (upcoming ? "gelecek" : "yayınlanmış"),
      );
    if (p.mode)
      reasons.push(
        {
          "Single player": "Tek başına oynanabilir",
          "Co-operative": "İş birlikli oyun modu",
          "Split screen": "Bölünmüş ekran desteği",
          Multiplayer: "Çok oyunculu mod",
        }[p.mode],
      );
    for (const l of p.languages)
      reasons.push(
        {
          Interface: "Türkçe arayüz",
          Subtitles: "Türkçe altyazı",
          Audio: "Türkçe seslendirme",
        }[l],
      );
    if (p.free) reasons.push("Ücretsiz olarak doğrulanmış");
    const matching = p.moods.filter((m) =>
      experiences[m][2].some((t) => g.traits.includes(t)),
    );
    if (p.moods.length) {
      criteria.push([30, matching.length / p.moods.length]);
      if (matching.length)
        reasons.push(
          matching.map((m) => experiences[m][1]).join(" · ") +
            " ile ilişkili tür ve temalar",
        );
    }
    if (p.genre) {
      criteria.push([20, 1]);
      reasons.push("Seçtiğin oyun türünde");
    }
    if (seed) {
      const traits = p.traits.length
        ? p.traits.filter((t) => seed.traits.includes(t))
        : seed.traits;
      const shared = traits.filter((t) => g.traits.includes(t));
      if (!shared.length) continue;
      criteria.push([15, shared.length / Math.max(1, traits.length)]);
      reasons.push(seed.name + " ile ortak tür ve temalar");
    }
    if (p.duration) {
      criteria.push([10, 1]);
      reasons.push("Ana hikaye yaklaşık " + Math.round(g.hours) + " saat");
    }
    if (g.score > 0) criteria.push([10, g.score / 100]);
    criteria.push([5, seen.has(g.id) ? 0 : 1]);
    const score =
      criteria.reduce((s, [w, v]) => s + w * v, 0) /
        criteria.reduce((s, [w]) => s + w, 0) -
      (seen.has(g.id) ? 0.25 : 0);
    (upcoming?future:current).push({
      ...g,
      releases,
      reasons: reasons.length
        ? reasons
        : ["Yayınlanmış oyunlar arasından keşif önerisi"],
      score,
      release: Math.min(...releases.map((r) => r.date)),
    });
  }
  return {current,future,seen};
}
function select(ranked,seen,surprise,limit){
  ranked.sort((a, b) => b.score - a.score || a.id - b.id);
  if (surprise) {
    const fresh = ranked.filter((g) => !seen.has(g.id));
    const pool = (fresh.length ? fresh : ranked).slice(0, 40);
    return pool.length ? [pool[Math.floor(Math.random() * pool.length)]] : [];
  }
  const counts = new Map(),
    result = [];
  for (const g of ranked) {
    if (g.series.some((s) => (counts.get(s) || 0) >= 2)) continue;
    result.push(g);
    g.series.forEach((s) => counts.set(s, (counts.get(s) || 0) + 1));
    if (result.length >= limit) break;
  }
  return result;
}

export function recommend(catalog,input={}, {now=Date.now(),surprise=false,upcoming=false,limit=7}={}){
  const {current,future,seen}=rank(catalog,input,now,upcoming);
  return select(upcoming?future:current,seen,surprise,limit);
}
export function recommendBoth(catalog,input={}, {now=Date.now(),surprise=false}={}){
  const {current,future,seen}=rank(catalog,input,now,undefined);
  return {games:select(current,seen,surprise,7),upcoming:select(future,seen,false,3)};
}
