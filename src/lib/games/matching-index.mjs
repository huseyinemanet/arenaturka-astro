import { articleText, normalize } from './detection.mjs';
import { loadArticle } from './repository.mjs';

const cache = new WeakMap();
const firstWord = (name) => name.split(/[ ']/, 1)[0];
function add(map, key, value) {
  let list = map.get(key);
  if (!list) map.set(key, (list = []));
  list.push(value);
}

// Only detector dependencies are retained. A title and all its aliases share
// one copy of provider relationships, never the full description or media.
export function matchingIndex(db) {
  const revision = db
    .prepare("SELECT revision FROM game_projection_revision_work WHERE domain='aliases'")
    .get().revision;
  const prior = cache.get(db);
  if (!db.isTransaction && prior?.revision === revision) return prior;
  if (!db.isTransaction) cache.delete(db);
  const words = new Map(),
    compact = new Map(),
    families = new Map(),
    all = [];
  const rows = db
    .prepare(
      `SELECT a.game_id,a.normalized,g.igdb_id,g.name,
   json_extract(g.metadata,'$.type','$.parentId','$.parentAliases','$.relatedIdentities') traits
   FROM game_aliases a JOIN games g ON g.id=a.game_id`,
    )
    .iterate();
  for (const row of rows) {
    let family = families.get(row.game_id);
    if (!family) {
      const [type, parentId, parentAliases, relatedIdentities] = JSON.parse(row.traits);
      family = {
        game_id: row.game_id,
        igdb_id: row.igdb_id,
        canonical: normalize(row.name),
        type,
        parentId,
        parentAliases,
        relatedIdentities,
        entries: [],
      };
      families.set(row.game_id, family);
      add(words, firstWord(family.canonical), family);
    }
    const { entries, ...identity } = family;
    const item = { ...identity, normalized: row.normalized };
    entries.push(item);
    all.push(item);
    add(words, firstWord(row.normalized), family);
    add(compact, row.normalized.replaceAll(' ', ''), family);
  }
  const order = new Map(all.map((alias, i) => [alias, i]));
  const index = {
    revision,
    all,
    select(article, aiName) {
      const found = new Set(words.get('') || []);
      const body = articleText(article.content);
      for (const text of [
        article.title,
        article.excerpt,
        body,
        body.slice(0, 600),
        article.category,
        ...(article.tags || []),
        aiName,
      ]) {
        if (!text) continue;
        const n = normalize(text);
        for (const token of n.split(/[ ']/)) for (const family of words.get(token) || []) found.add(family);
        if (String(text).startsWith('#'))
          for (const family of compact.get(n.replaceAll(' ', '')) || []) found.add(family);
      }
      return [...found].flatMap((f) => f.entries).sort((a, b) => order.get(a) - order.get(b));
    },
  };
  if (!db.isTransaction) cache.set(db, index);
  return index;
}

// A new game can change evidence through a mention, a name collision, or
// compact hashtag ownership. Unknown/old writers and edits use the full path.
export function affectedPosts(db, ids, applied, target) {
  if (target <= applied || target - applied > 32) return ids;
  const rows = db
    .prepare('SELECT names FROM game_catalog_additions WHERE epoch>? AND epoch<=?')
    .all(applied, target);
  if (rows.length !== target - applied) return ids;
  const names = rows.flatMap((row) => JSON.parse(row.names));
  if (!names.length || names.length > 128 || names.some((n) => !n)) return ids;
  const compact = names.map((n) => n.replaceAll(' ', ''));
  const ai = db.prepare("SELECT 1 FROM game_ai_runs WHERE post_id=? AND status='completed' LIMIT 1");
  return ids.filter(({ post_id }) => {
    const article = loadArticle(db, post_id);
    if (!article || ai.get(post_id)) return true;
    const body = articleText(article.content);
    const text = [article.title, body, body.slice(0, 600), article.excerpt, article.category, ...article.tags]
      .map(normalize)
      .join(' ')
      .replaceAll(' ', '');
    return compact.some((n) => text.includes(n));
  });
}
