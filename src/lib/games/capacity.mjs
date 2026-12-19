// No address, session or query data. The budgets cover anonymous cache misses
// only. Keep the homepage, members, editors, and other handlers independent.
export function gameAdmission(clock = () => performance.now()) {
  const limits = new Map();
  return async function admit(path, next) {
    const family = /^\/api\/ne-oynasam\/?$/.test(path)
      ? 'advisor'
      : /^\/(oyun|oyunlar|oyun-cikis-takvimi|ne-oynasam|api\/takvim)(\/|$)/.test(path)
        ? 'catalog'
        : '';
    if (!family) return next();
    const now = clock();
    const rate = family === 'advisor' ? 5 : 8;
    const bucket = limits.get(family) || { at: now, tokens: rate, active: 0 };
    limits.set(family, bucket);
    bucket.tokens = Math.min(rate, bucket.tokens + ((now - bucket.at) * rate) / 1000);
    bucket.at = now;
    if (bucket.tokens < 1 || bucket.active >= (family === 'advisor' ? 2 : 4)) {
      return new Response('Kısa bir süre sonra tekrar deneyin.', {
        status: 429,
        headers: { 'Retry-After': '2', 'Cache-Control': 'private, no-store' },
      });
    }
    bucket.active++;
    bucket.tokens--;
    try {
      return await next();
    } finally {
      bucket.active--;
    }
  };
}
export const admitGame = gameAdmission();

export function gameDelay(current, max, stall, rss) {
  if ((max > 0 && current >= max * 0.94) || stall >= 5 || rss >= 384 * 1024 ** 2) return 500;
  if ((max > 0 && current >= max * 0.85) || stall >= 1 || rss >= 300 * 1024 ** 2) return 150;
  return 25;
}
