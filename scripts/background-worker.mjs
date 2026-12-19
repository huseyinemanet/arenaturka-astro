import { advanceDirectory } from '../src/lib/games/directory.mjs';
import { gamePause } from './game-pressure.mjs';
import { scheduleGames } from '../src/lib/games/worker.mjs';
import { indexNowTick } from '../src/lib/indexnow.mjs';
import { jobs } from '../src/lib/background-jobs.mjs';
import { processWorkerTick } from '../src/lib/job-worker.mjs';
import { setTimeout as pause } from 'node:timers/promises';
const owner = jobs.newOwner();
let stopping = false,
  nextSchedule = 0,
  idle = 2000;
jobs.db.exec('PRAGMA busy_timeout=100');
for (const signal of ['SIGTERM', 'SIGINT'])
  process.on(signal, () => {
    stopping = true;
  });
while (!stopping) {
  try {
    jobs.heartbeat();
    if (Date.now() >= nextSchedule) {
      idle = scheduleGames(jobs) ? 2000 : Math.min(idle * 2, 15000);
      nextSchedule = Date.now() + idle;
    }
    const worked = await processWorkerTick(owner);
    if (worked) {
      idle = 2000;
      nextSchedule = Date.now() + gamePause();
    }
    await indexNowTick(jobs.db);
    const indexing=advanceDirectory(jobs.db);
    await pause(indexing ? gamePause() : worked ? 25 : Math.min(500, Math.max(25, nextSchedule - Date.now())));
  } catch {
    console.error('Background worker temporarily unavailable');
    await pause(1000);
  }
}
jobs.release(owner);
jobs.db.close();
