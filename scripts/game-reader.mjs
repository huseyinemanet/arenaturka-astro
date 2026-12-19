import { setPriority } from 'node:os';
import { db } from '../src/lib/db.mjs';
import { profilesById, similarGames, similarityIndex } from '../src/lib/games/profiles.mjs';
import {
  recommendationCatalog,
  recommendationsFor,
  recommendationById,
} from '../src/lib/games/recommendation-catalog.mjs';
import { searchRecommendations } from '../src/lib/games/recommendation-search.mjs';

if (
  !process.send ||
  process.env.ARENA_GAME_READER !== '1' ||
  db.prepare('PRAGMA query_only').get().query_only !== 1
)
  throw new Error('Expected private read-only game reader');
process.on('disconnect', () => process.exit(0));
try {
  setPriority(0, 5);
} catch {}
function execute(op, input) {
  switch (op) {
    case 'id':
      return { game: recommendationById(db, input) };
    case 'search':
      return { games: searchRecommendations(db, input) };
    case 'recommend':
      return recommendationsFor(db, input.preferences, { surprise: input.surprise });
    case 'similar': {
      const [game] = profilesById(db, [input]);
      if (!game) return [];
      return similarGames(db, game, 5).map(({ id, slug, name, count, cover, cover_id }) => ({
        id,
        slug,
        name,
        count,
        cover,
        cover_id,
      }));
    }
    default:
      throw new Error('Unknown game operation');
  }
}
process.on('message', ({ id, op, input }) => {
  try {
    process.send({ id, value: execute(op, input) });
  } catch {
    process.send({ id, failed: true });
  }
});
// Populate outside HTTP. Readers also check revisions on demand, so updates
// and expiring free offers never have to wait for the periodic refresh.
function warm() {
  recommendationCatalog(db);
  similarityIndex(db);
}
warm();
process.send({ ready: true });
setInterval(warm, 30000).unref();
