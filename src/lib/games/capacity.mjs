// No address, session or query data. The budgets cover anonymous cache misses
// only. Keep the homepage, members, editors, and other handlers independent.
export function gameAdmission(clock = () => performance.now()) {
  const scheduler = renderScheduler();
  const limits = new Map();
  return async function admit(path, next, signal) {
    const family = /^\/api\/ne-oynasam\/?$/.test(path)
      ? 'advisor'
      : /^\/(oyun|oyunlar|oyun-cikis-takvimi|ne-oynasam|api\/takvim)(\/|$)/.test(path)
        ? 'catalog'
        : '';
    if (!family) return path.startsWith('/api/') ? next() : scheduler.regular(next);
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
      return await (family === 'catalog' && !path.startsWith('/api/')
        ? scheduler.catalog(next, signal)
        : next());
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

// Let socket reads and pending article renders run before starting another
// anonymous catalog render. Admission bounds the queue. A deadline keeps a
// steady flow of articles from indefinitely delaying any catalog request.
export function renderScheduler(grace = 120) {
  let foreground = 0;
  const waiting = new Set();
  let tail = Promise.resolve();
  const turn = () => new Promise((resolve) => setImmediate(resolve));
  async function regular(next) {
    foreground++;
    try {
      return await next();
    } finally {
      if (--foreground === 0) for (const resume of waiting) resume();
    }
  }
  async function catalog(next, signal) {
    const deadline = performance.now() + grace;
    const previous = tail;
    let release;
    tail = new Promise((resolve) => {
      release = resolve;
    });
    const slot = new Promise((resolve) => {
      const timer = setTimeout(resolve, grace);
      previous.then(() => {
        clearTimeout(timer);
        resolve();
      });
    });
    try {
      // Allow sockets from the same burst to reach Astro even if their
      // route resolution takes an extra poll cycle.
      await Promise.all([slot, new Promise((resolve) => setTimeout(resolve, 3))]);
      const remaining = deadline - performance.now();
      if (foreground && remaining > 0 && !signal?.aborted) {
        await new Promise((resolve) => {
          function resume() {
            clearTimeout(timer);
            waiting.delete(resume);
            signal?.removeEventListener('abort', resume);
            resolve();
          }
          const timer = setTimeout(resume, remaining);
          waiting.add(resume);
          signal?.addEventListener('abort', resume, { once: true });
        });
      }
      await turn();
      if (signal?.aborted)
        return new Response(null, {
          status: 499,
          headers: { 'Cache-Control': 'private, no-store' },
        });
      return await next();
    } finally {
      release();
    }
  }
  return { regular, catalog };
}
