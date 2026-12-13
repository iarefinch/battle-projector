/**
 * Seeded random numbers and dice for the simulator.
 *
 * Every simulated game takes a seed, so the same seed always plays out the same way: a result can
 * be reproduced, watched again or debugged. Shared by browser, worker and Node (global `SimRng`).
 *
 *   const rng = SimRng.create(42);
 *   rng.d6()                       → 1..6
 *   SimRng.roll('D6+1', rng)       → dice expression rolled
 *   SimRng.mean('2D3')             → its average (used by the AI to estimate damage)
 */
(function (root) {
  'use strict';

  /** mulberry32: small, fast, good enough for dice. Returns a function giving floats in [0, 1). */
  function mulberry32(seed) {
    let a = seed >>> 0;
    return function () {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  /** A generator with dice helpers. */
  function create(seed) {
    const next = mulberry32(seed);
    const rng = {
      seed,
      next,
      int: n => Math.floor(next() * n), // 0..n-1
      die: n => 1 + Math.floor(next() * n), // 1..n
      d6: () => 1 + Math.floor(next() * 6),
      d3: () => 1 + Math.floor(next() * 3),
      pick: arr => arr[Math.floor(next() * arr.length)],
    };
    return rng;
  }

  /** "2D6+1" → { n: 2, sides: 6, plus: 1 }; plain numbers → { n: 0, sides: 0, plus: value }. */
  function parse(expr) {
    if (typeof expr === 'number') return { n: 0, sides: 0, plus: expr };
    const s = String(expr).replace(/\s+/g, '').toUpperCase();
    const m = s.match(/^(\d*)D(\d+)([+-]\d+)?$/);
    if (m) return { n: m[1] ? +m[1] : 1, sides: +m[2], plus: m[3] ? +m[3] : 0 };
    if (/^-?\d+$/.test(s)) return { n: 0, sides: 0, plus: +s };
    throw new Error(`Can't read dice value "${expr}"`);
  }

  /** Roll a dice expression (or return a fixed number). */
  function roll(expr, rng) {
    const d = parse(expr);
    let t = d.plus;
    for (let i = 0; i < d.n; i++) t += rng.die(d.sides);
    return t;
  }

  /** Average of a dice expression. */
  function mean(expr) {
    const d = parse(expr);
    return d.plus + (d.n * (d.sides + 1)) / 2;
  }

  const api = { create, parse, roll, mean };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.SimRng = api;
})(this);
