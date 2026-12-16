/**
 * Web Worker that runs simulations off the page's main thread, so the page stays responsive.
 *
 * Messages in:
 *   { type: 'part', opts, from, to }  → posts { type: 'progress', done } then { type: 'part', games }: part of a batch
 *   { type: 'replay', opts, info }    → posts { type: 'replay', game } (a battle-replay file for one seed)
 * Errors come back as { type: 'error', message }.
 */
/* global importScripts, SimEngine, SimBatch */
importScripts('../unit-labels.js', 'rng.js', 'geometry.js', 'combat.js', 'mission.js', 'areas.js', 'missions.js', 'abilities.js', 'effects.js', 'ai.js', 'evaluate.js', 'planner.js', 'engine.js', 'batch.js');

self.onmessage = e => {
  const { type, opts, info } = e.data;
  try {
    if (type === 'part') {
      const games = SimBatch.play(opts, e.data.from, e.data.to, done => self.postMessage({ type: 'progress', done }));
      self.postMessage({ type: 'part', games });
    } else if (type === 'replay') {
      const result = SimEngine.play({ ...opts, record: true });
      self.postMessage({ type: 'replay', game: SimEngine.toReplay(result, info) });
    }
  } catch (err) {
    self.postMessage({ type: 'error', message: err.message });
  }
};
