/**
 * Run many simulated games and summarise them.
 *
 *   SimBatch.run({ ...SimEngine.play options, n, firstMode, seedStart }, onProgress) → stats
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

  function run(opts, onProgress) {
    const n = Math.max(1, opts.n | 0 || 100);
    const seedStart = opts.seedStart >>> 0 || 1;
    const mode = opts.firstMode || 'alternate';
    const games = [];
    const unitIds = [...opts.armies.a, ...opts.armies.b].map(u => u.id);
    const survived = Object.fromEntries(unitIds.map(id => [id, 0]));
    const strats = { a: {}, b: {} }; // stratagem name -> times used, per side
    const cards = { a: {}, b: {} }; // secondary card name -> VP scored with it, per side

    for (let i = 0; i < n; i++) {
      const seed = seedStart + i;
      const first =
        mode === 'a' || mode === 'b'
          ? mode
          : mode === 'random'
            ? (seed * 2654435761) >>> 31
              ? 'a'
              : 'b'
            : i % 2
              ? 'b'
              : 'a';
      const r = SimEngine.play({ ...opts, first, seed, record: false });
      games.push({
        seed,
        first,
        winner: r.winner,
        vp: r.vp,
        primary: r.primary,
        secondary: r.secondary,
        rounds: r.rounds,
      });
      if (r.mission)
        for (const s of ['a', 'b'])
          for (const [name, vp] of Object.entries(r.mission[s].cards)) cards[s][name] = (cards[s][name] || 0) + vp;
      (r.strats || [[], []]).forEach((list, k) => list.forEach(s => (strats['ab'[k]][s] = (strats['ab'[k]][s] || 0) + 1)));
      const lost = new Set([...r.lost.a, ...r.lost.b]);
      unitIds.forEach(id => {
        if (!lost.has(id)) survived[id]++;
      });
      if (onProgress && (i % 25 === 24 || i === n - 1)) onProgress(i + 1, n);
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

  const api = { run };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.SimBatch = api;
})(this);
