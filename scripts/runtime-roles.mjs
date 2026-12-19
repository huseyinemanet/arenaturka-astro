export const workers = {
  seo: 'scripts/opportunity-worker.mjs',
  background: 'scripts/background-worker.mjs',
  mail: 'scripts/mail-worker.mjs',
  payment: 'scripts/iyzico-worker.mjs',
};

// Each stage separates one more worker. Older layouts remain usable for rollback.
export function localWorkers(layout = 'all', role = 'web') {
  const names = Object.keys(workers);
  if (role !== 'web') {
    if (!names.includes(role)) throw new Error('Unknown worker');
    return [role];
  }
  if (layout !== 'all' && !names.includes(layout)) throw new Error('Unknown layout');
  return names.slice(names.indexOf(layout) + 1);
}
