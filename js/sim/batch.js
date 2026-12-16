/**
 * Run many simulated games and summarise them.
 *
 *   SimBatch.run({ ...SimEngine.play options, n, firstMode, seedStart }, onProgress) → stats
 *   SimBatch.play(opts, from, to, onProgress) → game records, SimBatch.summarise(opts, records) → stats: the same in
 *   two steps, so the page can share a batch between workers (js/sim/pool.js)
 *
 * firstMode: "a" | "b" (that side always goes first), "alternate" (half each, the default) or
 * "random". The summary also names a few seeds worth watching: a typical game and each side's
 * best win, which SimEngine.play can replay exactly with `record: true`.
 *
 * Shared by browser, worker and Node (global `SimBatch`).
 */
(function (root) {
  'use strict';

  const SimEngine = typeof module === 'object' && module.exports ? require('./engine.js') : root.SimEngine;

  const blank = () => ({ n: 0, a: 0, b: 0, draw: 0 });
  const pct = (k, of) => (of ? Math.round((1000 * k) / of) / 10 : 0);

  /** Who goes first in game `i` of a batch. */
  function firstIn(mode, i, seed) {
    if (mode === 'a' || mode === 'b') return mode;
    if (mode === 'random') return (seed * 2654435761) >>> 31 ? 'a' : 'b';
    return i % 2 ? 'b' : 'a';
  }

  /**
   * Play games `from` (included) to `to` (excluded) of a batch: one short record each, in order. Parts of a batch can
   * be played anywhere (js/sim/pool.js) and joined: game i is the same whoever plays it.
   */
  function play(opts, from, to, onProgress) {
    const seedStart = opts.seedStart >>> 0 || 1;
    const games = [];
    for (let i = from; i < to; i++) {
      const seed = seedStart + i;
      const first = firstIn(opts.firstMode || 'alternate', i, seed);
      const r = SimEngine.play({ ...opts, first, seed, record: false });
      games.push({
        seed,
        first,
        winner: r.winner,
        vp: r.vp,
        primary: r.primary,
        secondary: r.secondary,
        lost: [...r.lost.a, ...r.lost.b],
        strats: r.strats || [[], []],
        cards: r.mission ? { a: r.mission.a.cards, b: r.mission.b.cards } : null,
      });
      const done = i + 1 - from;
      if (onProgress && (done % 25 === 0 || i === to - 1)) onProgress(done, to - from);
    }
    return games;
  }

  /** Statistics of a whole batch from its game records. */
  function summarise(opts, games) {
    const n = games.length;
    const seedStart = opts.seedStart >>> 0 || 1;
    const mode = opts.firstMode || 'alternate';
    const unitIds = [...opts.armies.a, ...opts.armies.b].map(u => u.id);
    const survived = Object.fromEntries(unitIds.map(id => [id, 0]));
    const strats = { a: {}, b: {} }; // stratagem name -> times used, per side
    const cards = { a: {}, b: {} }; // secondary card name -> VP scored with it, per side
    for (const g of games) {
      if (g.cards)
        for (const s of ['a', 'b'])
          for (const [name, vp] of Object.entries(g.cards[s])) cards[s][name] = (cards[s][name] || 0) + vp;
      g.strats.forEach((list, k) => list.forEach(x => (strats['ab'[k]][x] = (strats['ab'[k]][x] || 0) + 1)));
      const lost = new Set(g.lost);
      unitIds.forEach(id => {
        if (!lost.has(id)) survived[id]++;
      });
    }

    const wins = blank(),
      byFirst = { a: blank(), b: blank() };
    const sum = { vp: [0, 0], primary: [0, 0], secondary: [0, 0] };
    const margins = [];
    for (const g of games) {
      wins.n++;
      wins[g.winner]++;
      byFirst[g.first].n++;
      byFirst[g.first][g.winner]++;
      for (const k of ['vp', 'primary', 'secondary']) {
        sum[k][0] += g[k][0];
        sum[k][1] += g[k][1];
      }
      margins.push(g.vp[0] - g.vp[1]);
    }
    const avg = k => [Math.round((10 * sum[k][0]) / n) / 10, Math.round((10 * sum[k][1]) / n) / 10];

    // Margin histogram in 10-point buckets from side B by 50+ to side A by 50+.
    const buckets = [];
    for (let lo = -60; lo < 60; lo += 10) buckets.push({ from: lo, to: lo + 10, count: 0 });
    for (const m of margins) {
      const b =
        buckets.find(x => m >= x.from && m < x.to) || (m < 0 ? buckets[0] : buckets[buckets.length - 1]);
      b.count++;
    }

    // Seeds worth watching.
    const sorted = games.slice().sort((x, y) => x.vp[0] - x.vp[1] - (y.vp[0] - y.vp[1]));
    const median = sorted[Math.floor(n / 2)];
    const watch = {
      typical: median.seed,
      bestA: sorted[n - 1].winner === 'a' ? sorted[n - 1].seed : null,
      bestB: sorted[0].winner === 'b' ? sorted[0].seed : null,
    };
    const firstOf = Object.fromEntries(games.map(g => [g.seed, g.first]));

    return {
      n,
      seedStart,
      firstMode: mode,
      wins: { a: pct(wins.a, n), b: pct(wins.b, n), draw: pct(wins.draw, n), counts: wins },
      byFirst: Object.fromEntries(
        ['a', 'b'].map(s => [
          s,
          {
            n: byFirst[s].n,
            a: pct(byFirst[s].a, byFirst[s].n),
            b: pct(byFirst[s].b, byFirst[s].n),
            draw: pct(byFirst[s].draw, byFirst[s].n),
          },
        ]),
      ),
      avgVP: avg('vp'),
      avgPrimary: avg('primary'),
      avgSecondary: avg('secondary'),
      margin: { median: median.vp[0] - median.vp[1], buckets },
      survival: Object.fromEntries(unitIds.map(id => [id, pct(survived[id], n)])),
      // Average VP per game from each secondary card, per side, best first (Chapter Approved only).
      cards: Object.fromEntries(
        ['a', 'b'].map(s => [
          s,
          Object.entries(cards[s])
            .sort((x, y) => y[1] - x[1])
            .map(([name, vp]) => ({ name, perGame: Math.round((10 * vp) / n) / 10 })),
        ]),
      ),
      // Average uses per game of each stratagem, per side, most used first.
      strats: Object.fromEntries(
        ['a', 'b'].map(s => [
          s,
          Object.entries(strats[s])
            .sort((x, y) => y[1] - x[1])
            .map(([name, times]) => ({ name, perGame: Math.round((100 * times) / n) / 100 })),
        ]),
      ),
      watch,
      firstOf,
    };
  }

  function run(opts, onProgress) {
    return summarise(opts, play(opts, 0, Math.max(1, opts.n | 0 || 100), onProgress));
  }

  const api = { run, play, summarise };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.SimBatch = api;
})(this);
