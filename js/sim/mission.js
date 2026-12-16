/**
 * Mission scoring for the simulator: who controls each objective, and victory points.
 *
 * This is a generic matched-play approximation, not any specific mission card: every setting
 * lives in DEFAULTS and can be changed per run (docs/simulator.md lists them).
 *
 * Shared by browser, worker and Node (global `SimMission`).
 */
(function (root) {
  'use strict';

  const SimGeo = typeof module === 'object' && module.exports ? require('./geometry.js') : root.SimGeo;

  const DEFAULTS = {
    rounds: 5,
    controlRange: 3, // inches from the objective marker to the edge of a unit
    primaryFrom: 2, // first battle round that scores primary points
    perObjective: 5, // primary VP per objective held at the end of your turn
    primaryPerTurn: 15, // cap per turn
    primaryMax: 50, // cap per game
    perKill: 3, // secondary stand-in: VP per enemy unit destroyed
    secondaryMax: 30,
    cpPerCommand: 1, // Command Points both players gain in each Command phase
  };

  /** Battlefield used when none is chosen: no terrain, 18" deployment strips, five objectives. */
  const OPEN_BOARD = {
    w: 60,
    h: 44,
    zones: {
      a: [
        [0, 0],
        [18, 0],
        [18, 44],
        [0, 44],
      ],
      b: [
        [42, 0],
        [60, 0],
        [60, 44],
        [42, 44],
      ],
    },
    objectives: [
      { x: 30, y: 22, name: 'Centre' },
      { x: 12, y: 10, name: 'A north' },
      { x: 12, y: 34, name: 'A south' },
      { x: 48, y: 10, name: 'B north' },
      { x: 48, y: 34, name: 'B south' },
    ],
    terrain: [],
    solid: [],
  };

  /** Total Objective Control of a unit's living models (a rule's -1 OC leaves each model at least 1). */
  const oc = u => {
    const mod = (u.mods && u.mods.OC) || 0;
    return u.models.reduce((n, m) => {
      if (m.w <= 0 || !m.profile.OC) return n;
      return n + (mod ? Math.max(1, m.profile.OC + mod) : m.profile.OC);
    }, (u.mods && u.mods.extraOC) || 0);
  };

  /**
   * Control of each objective: "a", "b" or "" (nobody, or a tie). A side keeps an objective it
   * already held while the other side doesn't out-number it (sticky control is common in missions).
   * `secured` ({ a: [index…], b: […] }, e.g. from a detachment rule) also stays with its side on a tie.
   */
  function control(board, units, previous, cfg = DEFAULTS, secured = null) {
    return (board.objectives || []).map((o, i) => {
      const sum = { a: 0, b: 0 };
      for (const u of units) {
        if (u.reserve || !u.models.some(m => m.w > 0)) continue;
        if (SimGeo.dist(u.pos, o) - u.r <= cfg.controlRange) sum[u.side] += oc(u);
      }
      if (sum.a > sum.b) return 'a';
      if (sum.b > sum.a) return 'b';
      const was = previous ? previous[i] || '' : '';
      if (was && secured && (secured[was] || []).includes(i)) return was;
      return sum.a === 0 ? was : '';
    });
  }

  /** Primary VP `side` scores at the end of its turn in `round`, respecting the caps. */
  function primary(side, round, obj, already, cfg = DEFAULTS) {
    if (round < cfg.primaryFrom) return 0;
    const held = obj.filter(c => c === side).length;
    return Math.max(0, Math.min(held * cfg.perObjective, cfg.primaryPerTurn, cfg.primaryMax - already));
  }

  /** Secondary stand-in VP for destroying a unit, respecting the cap. */
  const secondary = (already, cfg = DEFAULTS) =>
    Math.max(0, Math.min(cfg.perKill, cfg.secondaryMax - already));

  const api = { DEFAULTS, OPEN_BOARD, control, primary, secondary, oc };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.SimMission = api;
})(this);
