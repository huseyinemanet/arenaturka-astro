import { publicProjection } from './projection-cache.mjs';

const parse = value => { try { return JSON.parse(value || '{}'); } catch { return {}; } };

const normalize = value => value.toLocaleLowerCase('tr').replaceAll('ı', 'i').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

// Bounded edit distance with adjacent transpositions. Short words and numbers
// require exact prefixes so typo tolerance does not swamp meaningful results.
function wordDistance(query, word, prefix) {
  if (query === word || (prefix && word.startsWith(query))) return 0;
  const limit = query.length >= 7 ? 2 : query.length >= 3 ? 1 : 0;
  if (query.length === 3 && word.length !== 4) return Infinity;
  if (!limit || /\d/.test(query) || /\d/.test(word)) return Infinity;
  if (word.length < query.length - limit || (!prefix && word.length > query.length + limit)) return Infinity;
  const target = prefix ? word.slice(0, query.length + limit) : word;
  let previous = Array.from({length: target.length + 1}, (_, i) => i);
  let beforePrevious;
  for (let i = 1; i <= query.length; i++) {
    const row = [i];
    for (let j = 1; j <= target.length; j++) {
      row[j] = Math.min(previous[j] + 1, row[j - 1] + 1,
        previous[j - 1] + (query[i - 1] === target[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && query[i - 1] === target[j - 2] && query[i - 2] === target[j - 1])
        row[j] = Math.min(row[j], beforePrevious[j - 2] + 1);
    }
    beforePrevious = previous;
    previous = row;
  }
  const distance = prefix ? Math.min(...previous.slice(Math.max(1, query.length - limit))) : previous[target.length];
  return distance <= limit ? distance : Infinity;
}
function typoDistance(words, nameWords) {
  // Match query words in order, permitting omitted title words, but never
  // reuse a single title word for multiple query words.
  let costs = Array(nameWords.length + 1).fill(0);
  for (let i = 0; i < words.length; i++) {
    const next = Array(nameWords.length + 1).fill(Infinity);
    for (let j = 1; j <= nameWords.length; j++)
      next[j] = Math.min(next[j - 1], costs[j - 1] + wordDistance(words[i], nameWords[j - 1], i === words.length - 1));
    costs = next;
  }
  return costs[nameWords.length];
}

// Search needs names, covers and traits, not recommendation scoring or releases.
export function searchRecommendations(db, query) {
  const q = normalize(query.slice(0, 160));
  if (q.length < 2) return [];
  const index = publicProjection(db, 'identity', 'recommendation-search', () => {
    const entries=[];
    for(const row of db.prepare(`SELECT g.id,g.name,g.cover_id,g.metadata,p.value profile
      FROM games g LEFT JOIN settings p ON p.key='game_profile:'||g.id ORDER BY g.id`).iterate()){
      const p = parse(row.profile);
      const m = { ...parse(row.metadata), ...p.metadata };
      if (m.parentId || m.versionParent || ['DLC / Addon','Expansion','Bundle','Pack'].includes(m.type) || p.recommendation?.excluded) continue;
      const name = p.name || row.name;
      entries.push({ id: row.id, name,
        image: p.cover || (row.cover_id ? 'https://images.igdb.com/igdb/image/upload/t_cover_big/'+row.cover_id+'.jpg' : ''),
        traits: [...(m.genres || []), ...(m.themes || [])],
        normalized: normalize(name),
        initials: normalize(name).split(/\s+/).map(w => w[0]).join('') });
    }
    return entries;
  });
  const compact = q.replaceAll(' ', '');
  const words = q.split(' ');
  const matches = [];
  // Keep exact matches available across the entire index, even after the
  // fuzzy budget runs out. Limit edit-distance work and retained results.
  const compare=(a,b)=>a.rank-b.rank || a.game.normalized.length-b.game.normalized.length || a.game.id-b.game.id;
  const offer=(game,rank)=>{
    const item={game,rank};
    if(matches.length===10 && compare(item,matches[9])>=0)return;
    matches.push(item);
    matches.sort(compare);
    if(matches.length>10)matches.pop();
  };
  let budget=2_000_000;
  const fuzzy=words.length<=6 && q.length<=48;
  const cost=words.reduce((sum,w)=>sum+w.length*(w.length+2),0);
  for (const game of index) {
    const { normalized: name, initials } = game;
    const nameWords = name.split(' ');
    const rank = name === q ? 0
      : name.startsWith(q + ' ') ? 1
      : name.startsWith(q) ? 2
      : (' ' + name + ' ').includes(' ' + q + ' ') ? 3
      : name.includes(' ' + q) ? 4
      : words.every(word => nameWords.some(part => part.startsWith(word))) ? 5
      : name.includes(q) ? 6
      : initials === compact ? 7
      : initials.startsWith(compact) ? 8 : -1;
    if (rank >= 0) offer(game,rank);
    else if (fuzzy && budget>0 && (matches.length<10 || matches[9].rank>=9) && nameWords.length>=words.length) {
      budget-=cost*nameWords.length;
      if(budget<0)continue;
      const distance = typoDistance(words, nameWords);
      if (distance <= 2) offer(game,9+distance);
    }
  }
  return matches.slice(0, 10).map(({game: {normalized, initials, ...game}}) => game);
}
