/**
 * Web Worker that runs simulations off the page's main thread, so the page stays responsive.
 *
 * Messages in:
 *   { type: 'batch',  opts }          → posts { type: 'progress', done, n } then { type: 'batch', stats }
 *   { type: 'replay', opts, info }    → posts { type: 'replay', game } (a battle-replay file for one seed)
 * Errors come back as { type: 'error', message }.
 */
/* global importScripts, SimEngine, SimBatch */
importScripts('../unit-labels.js', 'rng.js', 'geometry.js', 'combat.js', 'mission.js', 'areas.js', 'missions.js', 'effects.js', 'ai.js', 'engine.js', 'batch.js');

self.onmessage = e => {
  const { type, opts, info } = e.data;
  try {
    if (type === 'batch') {
      const stats = SimBatch.run(opts, (done, n) => self.postMessage({ type: 'progress', done, n }));
      self.postMessage({ type: 'batch', stats });
    } else if (type === 'replay') {
      const result = SimEngine.play({ ...opts, record: true });
      self.postMessage({ type: 'replay', game: SimEngine.toReplay(result, info) });
    }
  } catch (err) {
    self.postMessage({ type: 'error', message: err.message });
  }
};
