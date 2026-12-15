/**
 * Tests for the simulator (js/sim/): dice, combat maths, geometry, army building, whole games
 * and batches. Uses the fictional test factions in data/armies/test-*.
 */
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const ListGWApp = require('../js/list-gwapp.js');
const F = require('../js/format.js');
const SimRng = require('../js/sim/rng.js');
const SimData = require('../js/sim/datasheets.js');
const SimAI = require('../js/sim/ai.js');
const SimCombat = require('../js/sim/combat.js');
const SimGeo = require('../js/sim/geometry.js');
const SimEngine = require('../js/sim/engine.js');
const SimBatch = require('../js/sim/batch.js');
const { loadLibraryFs } = require('../tools/lib/fs-library.js');

const lib = loadLibraryFs();
const list = name =>
  ListGWApp.parse(fs.readFileSync(path.join(__dirname, '..', 'data', 'samples', name), 'utf8'));
const LEGION = list('test-legion.txt'),
  HORDE = list('test-horde.txt');
const BOARD = require('../games/2026-12-07-death-guard-vs-emperors-children.json').board;
const armies = () => ({
  a: SimData.buildArmy(lib, LEGION, 'a').units,
  b: SimData.buildArmy(lib, HORDE, 'b').units,
});
const names = { a: 'Test Legion', b: 'Test Horde' };

test('dice: parse, roll and mean', () => {
  assert.deepEqual(SimRng.parse('2D6+1'), { n: 2, sides: 6, plus: 1 });
  assert.equal(SimRng.mean('D6'), 3.5);
  assert.equal(SimRng.mean('D3+1'), 3);
  assert.equal(SimRng.mean(4), 4);
  const rng = SimRng.create(5);
  for (let i = 0; i < 200; i++) {
    const r = SimRng.roll('2D6', rng);
    assert.ok(r >= 2 && r <= 12);
  }
  assert.throws(() => SimRng.parse('banana'), /Can't read/);
});

test('dice: same seed, same numbers', () => {
  const a = SimRng.create(99),
    b = SimRng.create(99);
  assert.deepEqual(
    [...Array(20)].map(() => a.d6()),
    [...Array(20)].map(() => b.d6()),
  );
});

test('combat: wound chart and saves', () => {
  assert.equal(SimCombat.woundTarget(8, 4), 2);
  assert.equal(SimCombat.woundTarget(5, 4), 3);
  assert.equal(SimCombat.woundTarget(4, 4), 4);
  assert.equal(SimCombat.woundTarget(3, 4), 5);
  assert.equal(SimCombat.woundTarget(4, 8), 6);
  const m = { profile: { Sv: 3, inv: 4 } };
  assert.equal(SimCombat.saveTarget(m, 0), 3);
  assert.equal(SimCombat.saveTarget(m, -1), 4, 'AP -1 worsens the save');
  assert.equal(SimCombat.saveTarget(m, -3), 4, 'invulnerable save takes over');
});

test('combat: 11th edition hit modifiers and Blast X', () => {
  const gun = flags => ({ type: 'ranged', flags: { anti: [], other: [], ...flags } });
  const t = { stealth: false, models: Array.from({ length: 11 }, () => ({ w: 1 })) };
  assert.equal(SimCombat.hitModifier(gun({}), t, { cover: true }), -1, 'cover is -1 to hit');
  assert.equal(SimCombat.hitModifier(gun({ ignoresCover: true }), t, { cover: true }), 0);
  assert.equal(SimCombat.hitModifier(gun({}), { ...t, stealth: true }, {}), -1, 'Stealth counts as cover');
  assert.equal(SimCombat.hitModifier({ ...gun({}), type: 'melee' }, t, { cover: true }), 0, 'melee ignores cover');
  assert.equal(SimCombat.hitModifier(gun({ heavy: true }), t, { stationary: true, plunging: true }), 1, 'capped at +1');
  assert.equal(SimCombat.blastBonus({ blast: true }, t), 2);
  assert.equal(SimCombat.blastBonus({ blast: 2 }, t), 4);
});

test('combat: simulated damage matches the expected value', () => {
  const mk = () => ({
    kw: new Set(),
    fnp: null,
    models: Array.from({ length: 30 }, () => ({ profile: { T: 4, Sv: 3, W: 1 }, w: 1, leader: false })),
  });
  const w = {
    name: 't',
    type: 'ranged',
    range: 24,
    A: 1,
    skill: 3,
    S: 4,
    AP: 0,
    D: 1,
    flags: SimData.weaponFlags([], lib.rules),
  };
  const rng = SimRng.create(3);
  let lost = 0;
  for (let i = 0; i < 3000; i++) lost += SimCombat.attack(w, 10, mk(), { rng, distance: 20 }).lost;
  const perAttack = lost / 30000,
    exp = SimCombat.expected(w, 1, mk());
  assert.ok(Math.abs(perAttack - exp) < 0.01, `${perAttack} vs ${exp}`);
});

test('combat: damage on one model does not spill over; mortal wounds do', () => {
  const rng = SimRng.create(1);
  const u = () => ({ fnp: null, models: [{ w: 2 }, { w: 2 }] });
  const a = u();
  assert.deepEqual(SimCombat.applyDamage(a, 5, false, rng), { lost: 2, slain: 1 });
  const b = u();
  assert.deepEqual(SimCombat.applyDamage(b, 3, true, rng), { lost: 3, slain: 1 });
  assert.equal(b.models[1].w, 1);
});

test('geometry: line of sight through a blocker, cover behind a wall', () => {
  const board = {
    w: 60,
    h: 44,
    solid: [
      [
        [28, 0],
        [32, 0],
        [32, 44],
        [28, 44],
      ],
    ],
    terrain: [
      {
        kind: 'wall',
        poly: [
          [40, 10],
          [41, 10],
          [41, 30],
          [40, 30],
        ],
      },
    ],
  };
  const u = { pos: { x: 10, y: 22 }, r: 1 },
    v = { pos: { x: 50, y: 22 }, r: 1 },
    w = { pos: { x: 20, y: 22 }, r: 1 };
  assert.equal(SimGeo.canSee(board, u, v), false);
  assert.equal(SimGeo.canSee(board, u, w), true);
  const s = { pos: { x: 35, y: 20 }, r: 1 },
    t = { pos: { x: 45, y: 20 }, r: 1 };
  assert.equal(SimGeo.hasCover(board, s, t), true);
  assert.equal(SimGeo.gap(u, w), 8);
});

test('army building: leaders join their bodyguard, missing datasheets are reported', () => {
  const a = SimData.buildArmy(lib, LEGION, 'a');
  assert.deepEqual(a.missing, []);
  assert.deepEqual(a.warnings, []);
  const led = a.units[0];
  assert.equal(led.name, 'Legion Captain + Shield Wardens');
  assert.equal(led.models.length, 6);
  assert.equal(led.models[led.models.length - 1].leader, true, 'the leader is the last casualty');
  const real = ListGWApp.parse(
    fs.readFileSync(path.join(__dirname, 'fixtures', 'gwapp-2026-12-07-death-guard.txt'), 'utf8'),
  );
  // The 7 Dec Death Guard list builds from the real datasheets (data/armies/death-guard).
  const dg = SimData.buildArmy(lib, real, 'a');
  assert.deepEqual(dg.missing, []);
  assert.ok(dg.units.some(u => u.name === 'Mortarion'));
  // Multi-profile weapons: a Deathshroud model swings one Manreaper profile, not both.
  const ds = dg.units.find(u => /Deathshroud/.test(u.name));
  const melee = SimAI.weaponGroups(ds, 'melee');
  assert.equal(melee.length, 1);
  assert.match(melee[0].weapon.name, /^Manreaper – /);
  const fake = { ...real, faction: 'Nobody Army' };
  assert.deepEqual(SimData.buildArmy(lib, fake, 'a').missing, ['faction "Nobody Army"']);
});

test('a whole game: deterministic, scored, and a valid replay', () => {
  const opts = { board: BOARD, armies: armies(), first: 'a', seed: 42, names };
  const r1 = SimEngine.play({ ...opts, record: true }),
    r2 = SimEngine.play({ ...opts, record: true });
  assert.deepEqual(r1.vp, r2.vp);
  assert.equal(r1.frames.length, r2.frames.length);
  assert.equal(r1.vp[0], r1.primary[0] + r1.secondary[0]);
  assert.ok(r1.primary[0] <= 50 && r1.secondary[0] <= 30);
  const game = SimEngine.toReplay(r1, { board: BOARD, lists: { a: LEGION, b: HORDE }, names });
  const { errors } = F.validate(game);
  assert.deepEqual(errors, []);
  assert.equal(game.meta.result.score[0], r1.vp[0]);
});

test('armies are not changed by playing', () => {
  const ar = armies();
  const before = JSON.stringify(ar.a.map(u => u.models.map(m => m.w)));
  SimEngine.play({ board: BOARD, armies: ar, seed: 7, names });
  assert.equal(JSON.stringify(ar.a.map(u => u.models.map(m => m.w))), before);
});

test('batch: percentages add up, first turn alternates, watched seeds replay', () => {
  const s = SimBatch.run({ board: BOARD, armies: armies(), names, n: 60, seedStart: 10 });
  assert.equal(Math.round(s.wins.a + s.wins.b + s.wins.draw), 100);
  assert.equal(s.byFirst.a.n, 30);
  assert.equal(
    s.margin.buckets.reduce((n, b) => n + b.count, 0),
    60,
  );
  const seed = s.watch.typical;
  const r = SimEngine.play({ board: BOARD, armies: armies(), names, seed, first: s.firstOf[seed] });
  assert.equal(r.vp[0] - r.vp[1], s.margin.median);
});
