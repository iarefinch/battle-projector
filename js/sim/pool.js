/**
 * Runs a batch of simulated games on several Web Workers at once, one per spare processor core.
 *
 *   SimPool.run(opts, onProgress) → Promise of stats (the same as SimBatch.run would give)
 *
 * Every game has its own seed, so the result doesn't depend on how many workers share the batch.
 * Browser only (global `SimPool`); needs js/sim/batch.js for the summary.
 */
(function (root) {
  'use strict';

  const WORKER = 'js/sim/worker.js';

  /** How many workers to use for n games: leave a core for the page, and don't start workers for a few games each. */
  const size = n =>
    Math.max(1, Math.min((root.navigator.hardwareConcurrency || 2) - 1, 8, Math.ceil(n / 25)));

  function run(opts, onProgress) {
    const n = Math.max(1, opts.n | 0 || 100);
    const k = size(n);
    const done = Array(k).fill(0);
    const workers = [];
    const part = i =>
      new Promise((resolve, reject) => {
        const w = new Worker(WORKER);
        workers.push(w);
        w.onerror = e => reject(new Error(e.message || 'the simulator could not start'));
        w.onmessage = ({ data }) => {
          if (data.type === 'progress') {
            done[i] = data.done;
            if (onProgress)
              onProgress(
                done.reduce((a, b) => a + b, 0),
                n,
              );
          } else if (data.type === 'part') resolve(data.games);
          else reject(new Error(data.message));
        };
        w.postMessage({
          type: 'part',
          opts,
          from: Math.floor((i * n) / k),
          to: Math.floor(((i + 1) * n) / k),
        });
      });
    return Promise.all(Array.from({ length: k }, (_, i) => part(i)))
      .then(parts => root.SimBatch.summarise(opts, parts.flat()))
      .finally(() => workers.forEach(w => w.terminate()));
  }

  root.SimPool = { run };
})(this);
