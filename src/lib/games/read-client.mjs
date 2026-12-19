import { fork } from 'node:child_process';
import { resolve } from 'node:path';

// One process per web slot. Only one operation crosses IPC at a time. An
// abandoned active read keeps its slot until the reply or the hard deadline.
export function createGameReader({
  data = process.env.DATA_DIR || './data',
  capacity = 8,
  timeout = 12000,
} = {}) {
  let child,
    active,
    sequence = 0,
    closed = false,
    ready = false;
  const queue = [];
  const failure = () => new Error('Game reader temporarily unavailable');
  function settle(job, error, value) {
    if (job.done) return;
    job.done = true;
    job.signal?.removeEventListener('abort', job.abort);
    if (error) job.reject(error);
    else job.resolve(value);
  }
  function finish(job, error, value) {
    clearTimeout(job.timer);
    settle(job, error, value);
  }
  function stop(proc) {
    if (!proc || proc !== child) return;
    ready = false;
    if (active) finish(active, failure());
    active = null;
    for (const job of queue.splice(0)) finish(job, failure());
    if (proc.exitCode === null && !proc.killed) proc.kill('SIGKILL');
  }
  function pump() {
    if (!child || !ready || active || !queue.length) return;
    const proc = child,
      job = (active = queue.shift());
    try {
      proc.send({ id: job.id, op: job.op, input: job.input }, (err) => {
        if (err) stop(proc);
      });
    } catch {
      stop(proc);
    }
  }
  function start() {
    if (child || closed) return;
    const proc = (child = fork(resolve('scripts/game-reader.mjs'), [], {
      env: {
        DATA_DIR: resolve(data),
        ARENA_SCHEMA_PREPARED: '1',
        ARENA_GAME_READER: '1',
        NODE_ENV: 'production',
      },
      execArgv: ['--max-old-space-size=192'],
      stdio: ['ignore', 'ignore', 'ignore', 'ipc'],
    }));
    const boot = setTimeout(() => stop(proc), 20000);
    boot.unref();
    proc.on('message', (msg) => {
      if (child !== proc || proc.killed) return;
      if (msg.ready) {
        clearTimeout(boot);
        ready = true;
      } else {
        if (!active || msg.id !== active.id) return;
        finish(active, msg.failed ? failure() : null, msg.value);
        active = null;
      }
      pump();
    });
    proc.once('error', () => stop(proc));
    proc.once('close', () => {
      clearTimeout(boot);
      if (child !== proc) return;
      stop(proc);
      child = null;
    });
    proc.unref();
    proc.channel?.unref();
  }
  /** @param {AbortSignal} [signal] */
  function read(op, input, signal = undefined) {
    if (closed || child?.killed || signal?.aborted || queue.length + Number(Boolean(active)) >= capacity)
      return Promise.reject(failure());
    return new Promise((resolve, reject) => {
      start();
      const job = { id: ++sequence, op, input, signal, resolve, reject, done: false };
      job.abort = () => {
        if (active === job) {
          settle(job, failure());
          return;
        }
        const pos = queue.indexOf(job);
        if (pos >= 0) queue.splice(pos, 1);
        finish(job, failure());
      };
      job.timer = setTimeout(() => {
        if (active === job) stop(child);
        else job.abort();
      }, timeout);
      signal?.addEventListener('abort', job.abort, { once: true });
      queue.push(job);
      pump();
    });
  }
  return {
    read,
    start,
    close() {
      closed = true;
      stop(child);
    },
    status: () => ({ pid: child?.pid, ready, waiting: queue.length, active: Boolean(active) }),
  };
}
export const gameReader = createGameReader();
