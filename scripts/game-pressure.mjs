import { readFileSync } from 'node:fs';
import { setPriority } from 'node:os';
import { gameDelay } from '../src/lib/games/capacity.mjs';

// CPU scheduling is independent from web. Sample once a second and leave
// non-game queue processing and heartbeat deadlines alone.
if (process.platform === 'linux') {
  try {
    setPriority(0, 8);
  } catch {
    console.warn('Worker priority unavailable');
  }
}
let sampled = -Infinity,
  delay = 25;
export function gamePause() {
  const now = performance.now();
  if (now - sampled >= 1000) {
    sampled = now;
    const read = (key) => {
      try {
        return readFileSync('/sys/fs/cgroup/memory.' + key, 'utf8');
      } catch {
        return '';
      }
    };
    const stats = read('stat');
    const inactive = Number(stats.match(/^inactive_file (\d+)/m)?.[1] || 0);
    delay = gameDelay(
      Number(read('current')) - inactive,
      Number(read('max')),
      Number(read('pressure').match(/some avg10=([\d.]+)/)?.[1] || 0),
      process.memoryUsage.rss(),
    );
  }
  return delay;
}
