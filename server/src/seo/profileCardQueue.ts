import { Worker } from 'node:worker_threads';
import { profileCardPath, type ProfileCardData } from 'shared/figures';

const cache = new Map<string, { bytes: Buffer; expires: number }>();
const maxCards = 64;
const ttl = 5 * 60_000;
const pending = new Map<string, Promise<Buffer>>();
const queue: {
  key: string;
  card: ProfileCardData;
  resolve: (bytes: Buffer) => void;
  reject: (error: Error) => void;
}[] = [];
let worker: Worker | undefined;
let stopping = false;

function createWorker() {
  // Development runs TS directly. Production has only compiled JS and no tsx dependency.
  if (import.meta.url.endsWith('.ts')) {
    return new Worker(
      `
      const { workerData } = require('node:worker_threads');
      const { tsImport } = require('node:module').createRequire(workerData)('tsx/esm/api');
      tsImport('./profileCardWorker.ts', workerData);
    `,
      { eval: true, workerData: import.meta.url, execArgv: [] },
    );
  }
  return new Worker(new URL('./profileCardWorker.js', import.meta.url), { execArgv: [] });
}

function abort(error: Error) {
  // A native call can take time to terminate. Don't start a second worker before exit.
  if (worker && !stopping) {
    stopping = true;
    void worker.terminate().catch(() => {});
    worker.unref();
  }
  for (const job of queue.splice(0)) job.reject(error);
}

function dispatch() {
  if (!queue.length) {
    worker?.unref();
    return;
  }
  try {
    if (!worker) {
      worker = createWorker();
      worker.on('error', abort);
      worker.on('exit', (code) => {
        worker = undefined;
        stopping = false;
        if (queue.length) abort(new Error(`Profile card worker exited with code ${code}`));
      });
      worker.on('message', complete);
    }
    worker.ref();
    worker.postMessage(queue[0].card);
  } catch (error) {
    abort(error instanceof Error ? error : new Error('Cannot start profile card rendering'));
  }
}

function complete(jpeg: Uint8Array | null) {
  const job = queue.shift();
  if (!job) return;
  if (jpeg?.length) {
    const bytes = Buffer.from(jpeg);
    if (bytes.length <= 512 * 1024) {
      if (cache.size >= maxCards) cache.delete(cache.keys().next().value!);
      cache.set(job.key, { bytes, expires: Date.now() + ttl });
    }
    job.resolve(bytes);
  } else {
    job.reject(new Error('Cannot render profile card'));
  }
  dispatch();
}

export function getProfileCard(card: ProfileCardData): Promise<Buffer> {
  const key = profileCardPath(card);
  const cached = cache.get(key);
  if (cached) {
    cache.delete(key);
    if (cached.expires > Date.now()) {
      cache.set(key, cached);
      return Promise.resolve(cached.bytes);
    }
  }
  const existing = pending.get(key);
  if (existing) return existing;
  if (stopping || pending.size >= 8) return Promise.reject(new Error('Profile card renderer busy'));

  // The deadline includes queueing. Only the oldest job is sent to the worker.
  const timer = setTimeout(() => abort(new Error('Profile card rendering timed out')), 5_000).unref();
  const result = new Promise<Buffer>((resolve, reject) => {
    queue.push({ key, card, resolve, reject });
  }).finally(() => {
    clearTimeout(timer);
    pending.delete(key);
  });
  pending.set(key, result);
  if (queue.length === 1) dispatch();
  return result;
}
