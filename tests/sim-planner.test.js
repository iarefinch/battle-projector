/**
 * Tests for the planner (js/sim/evaluate.js, js/sim/planner.js): small positions with an obvious right decision, and
 * a check that it still beats the simple AI.
 */
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const ListGWApp = require('../js/list-gwapp.js');
const SimAbilities = require('../js/sim/abilities.js');
const SimBatch = require('../js/sim/batch.js');
const SimData = require('../js/sim/datasheets.js');
const SimEngine = require('../js/sim/engine.js');
const SimEval = require('../js/sim/evaluate.js');
const SimGeo = require('../js/sim/geometry.js');
const SimMission = require('../js/sim/mission.js');
const SimPlanner = require('../js/sim/planner.js');
const { loadLibraryFs } = require('../tools/lib/fs-library.js');

const lib = loadLibraryFs();
const BOARD = SimMission.OPEN_BOARD;
const weapon = (type, o) => ({
  name: type,
  type,
  range: type === 'melee' ? 0 : 24,
  A: 3,
  skill: 3,
  S: 5,
  AP: -1,
  D: 1,
  flags: SimData.weaponFlags([], lib.rules),
  ...o,
});

/** `n` models at (x, y); `melee` and `gun` override the weapons (false for none). */
function unit(
  id,
  side,
  x,
  y,
  { n = 5, T = 4, Sv = 4, W = 1, OC = 1, M = 6, pts = 100, melee = {}, gun = false } = {},
) {
  const weapons = [melee && weapon('melee', melee), gun && weapon('ranged', gun)].filter(Boolean);
  return {
    id,
    side,
    name: id,
    label: id,
    pts,
    r: 1,
    kw: new Set(['Infantry']),
    fnp: null,
    status: {},
    marks: [],
    abilities: [],
    pos: { x, y },
    move: M,
    baseMove: M,
    reserve: false,
    mods: { T: 0, Sv: 0, M: 0, OC: 0, hitMelee: 0, hitRanged: 0, sustained: 0, ...SimAbilities.NONE },
    models: Array.from({ length: n }, () => ({
      name: 'M',
      profile: { M, T, Sv, W, OC },
      w: W,
      leader: false,
      weapons,
    })),
  };
}
const state = (units, o = {}) => ({
  units,
  round: 2,
  cfg: { ...SimMission.DEFAULTS },
  board: BOARD,
  obj: BOARD.objectives.map(() => ''),
  cp: { a: 0, b: 0 },
  secured: { a: [], b: [] },
  rangeBonus: { a: 0, b: 0 },
  stratsUsed: { a: [], b: [] },
  names: { a: 'A', b: 'B' },
  phaseFx: {},
  style: { a: 'balanced', b: 'balanced' },
  vp: { a: 0, b: 0 },
  ...o,
});
const none = new Set();
const build = st => {
  const ctx = SimEval.build(st, 'a', SimPlanner.STYLES.balanced);
  ctx.here = () => 0;
  return ctx;
};

test('evaluate: finishing a unit is worth more than the same damage spread out', () => {
  assert.equal(SimEval.share(10, 10), 1);
  assert.ok(SimEval.share(5, 10) < 0.5);
  assert.equal(SimEval.share(50, 10), 1, 'overkill adds nothing');
});

test('evaluate: charge odds use bonuses and re-rolls', () => {
  const u = unit('u', 'a', 10, 22);
  const plain = SimEval.chargeOdds(u, 10);
  u.abilities = [{ name: 'x', sim: { charge: { reroll: true } } }];
  assert.ok(SimEval.chargeOdds(u, 10) > plain);
});

test('evaluate: danger falls with distance, and an enemy with a better target near is less of a threat', () => {
  const u = unit('u', 'a', 10, 22),
    foe = unit('foe', 'b', 24, 22, { n: 10 });
  const at = (units, x) => SimEval.danger(build(state(units)), u, { x, y: 22 });
  assert.ok(at([u, foe], 18) > at([u, foe], 5));
  assert.equal(at([u, foe], 2), 0, 'out of reach');
  const bait = unit('bait', 'a', 22, 27, { pts: 300, n: 3 });
  assert.ok(at([u, foe, bait], 18) < at([u, foe], 18));
});

test('planner: a weak unit does not charge a strong one alone', () => {
  const weak = unit('weak', 'a', 20, 22, { pts: 150, n: 5, W: 1, melee: { A: 1, S: 4, AP: 0 } });
  const brute = unit('brute', 'b', 25, 22, {
    pts: 400,
    n: 6,
    T: 6,
    Sv: 2,
    W: 4,
    melee: { A: 5, S: 8, AP: -2, D: 2 },
  });
  assert.equal(SimPlanner.nextCharge(state([weak, brute]), 'a', none), null);
});

test('planner: two units together are worth a charge that neither makes alone', () => {
  const pair = [
    unit('p1', 'a', 20, 20, { pts: 120, n: 5, Sv: 5 }),
    unit('p2', 'a', 20, 24, { pts: 120, n: 5, Sv: 5 }),
  ];
  const foe = () => unit('foe', 'b', 25, 22, { pts: 200, n: 6, Sv: 4, W: 1, melee: { A: 4, S: 5, AP: -2 } });
  const net = group => {
    const v = foe();
    return SimEval.trade(
      build(state([...pair, v])),
      group.map(u => ({ u, odds: 0.9 })),
      v,
    );
  };
  assert.ok(net(pair) > net([pair[0]]) + net([pair[1]]), `${net(pair)} for both, ${net([pair[0]])} each`);
});

test('planner: charges a target it will wipe out', () => {
  const st = state([
    unit('killer', 'a', 20, 22, { n: 10 }),
    unit('prey', 'b', 25, 22, { n: 5, Sv: 6, melee: { A: 1 } }),
  ]);
  const c = SimPlanner.nextCharge(st, 'a', none);
  assert.deepEqual([c.u.id, c.v.id], ['killer', 'prey']);
});

test('planner: units walk onto free objectives, and do not all crowd the same one', () => {
  const [o1, o2] = [BOARD.objectives[0], BOARD.objectives[1]];
  const units = [0, 1].map(i =>
    unit(`u${i}`, 'a', o1.x + (o2.x > o1.x ? 2 : -2), (o1.y + o2.y) / 2 + i * 3 - 1.5, { M: 14 }),
  );
  const foe = unit('foe', 'b', BOARD.w - 3, BOARD.h - 3, { n: 1 });
  const orders = SimPlanner.planMovement(state([...units, foe]), 'a');
  const held = units.map(u =>
    BOARD.objectives.findIndex(o => SimGeo.dist(orders[u.id] ? orders[u.id].to : u.pos, o) - u.r <= 3),
  );
  assert.ok(
    held.every(i => i >= 0),
    `on objectives: ${held}`,
  );
  assert.notEqual(held[0], held[1]);
});

test('planner: a unit holding an objective with nothing to gain elsewhere stays on it', () => {
  const o = BOARD.objectives[0];
  const keeper = unit('keeper', 'a', o.x, o.y, { M: 5 });
  const foe = unit('foe', 'b', BOARD.w - 3, BOARD.h - 3, { n: 1 });
  const st = state([keeper, foe], { round: 5 });
  st.obj[0] = 'a';
  const order = SimPlanner.planMovement(st, 'a').keeper;
  assert.ok(!order || SimGeo.dist(order.to, o) - keeper.r <= 3);
});

test('planner: planning changes nothing in the game', () => {
  const st = state([unit('a1', 'a', 12, 12), unit('a2', 'a', 12, 30), unit('b1', 'b', 40, 22, { gun: {} })]);
  const before = JSON.stringify(st.units.map(u => [u.pos, u.models.map(m => m.w)]).concat([st.obj]));
  SimPlanner.planMovement(st, 'a');
  SimPlanner.nextCharge(st, 'a', none);
  assert.equal(JSON.stringify(st.units.map(u => [u.pos, u.models.map(m => m.w)]).concat([st.obj])), before);
});

// ---------- whole games ----------

const sample = (f, s) =>
  SimData.buildArmy(
    lib,
    ListGWApp.parse(fs.readFileSync(path.join(__dirname, '..', 'data', 'samples', f), 'utf8')),
    s,
  ).units;

test('planner: beats the simple AI with either army', () => {
  const armies = { a: sample('test-legion.txt', 'a'), b: sample('test-horde.txt', 'b') };
  const wins = brain => SimBatch.run({ board: BOARD, armies, n: 60, brain }).wins;
  const asA = wins({ a: 'planner', b: 'simple' }).a,
    asB = wins({ a: 'simple', b: 'planner' }).b;
  assert.ok((asA + asB) / 2 > 55, `won ${asA}% and ${asB}%`);
});

test('planner: every style plays a full game, the same way each time', () => {
  const armies = { a: sample('test-legion.txt', 'a'), b: sample('test-horde.txt', 'b') };
  for (const style of Object.keys(SimPlanner.STYLES)) {
    const play = () => SimEngine.play({ board: BOARD, armies, seed: 7, style: { a: style, b: style } });
    assert.deepEqual(play().vp, play().vp);
  }
});

test('batch: played in parts and joined gives the same statistics as in one go', () => {
  const opts = {
    board: BOARD,
    armies: { a: sample('test-legion.txt', 'a'), b: sample('test-horde.txt', 'b') },
    n: 12,
    seedStart: 3,
  };
  assert.deepEqual(
    SimBatch.summarise(opts, [...SimBatch.play(opts, 0, 5), ...SimBatch.play(opts, 5, 12)]),
    SimBatch.run(opts),
  );
});
