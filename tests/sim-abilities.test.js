/**
 * Tests for datasheet abilities in the simulator (js/sim/abilities.js): what each kind of `sim` description does.
 */
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const SimAbilities = require('../js/sim/abilities.js');
const SimMission = require('../js/sim/mission.js');
const SimRng = require('../js/sim/rng.js');

/** A unit of `n` models at x, with abilities given as `sim` descriptions. */
function unit(id, side, x, sims = [], { n = 1, W = 10, kw = ['Infantry'], pts = 100 } = {}) {
  return {
    id,
    side,
    name: id,
    pts,
    r: 1,
    move: 6,
    kw: new Set(kw),
    fnp: null,
    status: {},
    pos: { x, y: 22 },
    mods: { hitMelee: 0, hitRanged: 0, ...SimAbilities.NONE },
    models: Array.from({ length: n }, () => ({ w: W, profile: { T: 4, Sv: 3, W, OC: 1 }, weapons: [] })),
    abilities: sims.map((sim, i) => ({ name: `Ability ${i}`, sim })),
  };
}
const state = (units, dice) => ({
  units,
  board: SimMission.OPEN_BOARD,
  rng: dice ? { d6: () => dice.shift() ?? 1, next: () => 0.5 } : SimRng.create(1),
});
const ctx = target => ({ target, value: v => v.pts, onKill: () => {} });
const left = u => u.models.reduce((n, m) => n + Math.max(0, m.w), 0);

test('abilities: auras reach friends in range with the keyword, and no one else', () => {
  const src = unit('src', 'a', 10, [{ aura: { range: 6, keyword: 'Infantry', cover: true } }]);
  const near = unit('near', 'a', 17),
    far = unit('far', 'a', 30),
    tank = unit('tank', 'a', 14, [], { kw: ['Vehicle'] }),
    foe = unit('foe', 'b', 12);
  SimAbilities.refresh(state([src, near, far, tank, foe]));
  assert.deepEqual(
    [near, far, tank, foe].map(u => u.mods.inCover),
    [true, false, false, false],
  );
});

test('abilities: a dead bearer gives nothing', () => {
  const src = unit('src', 'a', 10, [{ defence: { damage: -1 } }]);
  src.models[0].w = 0;
  src.models.push({ w: 2, part: 'other', profile: {}, weapons: [] });
  src.abilities[0].part = 'leader';
  src.models[0].part = 'leader';
  SimAbilities.refresh(state([src]));
  assert.equal(src.mods.defDamage, 0);
});

test('abilities: damaged models hit worse, only at or below the threshold', () => {
  const u = unit('u', 'a', 10, [{ damaged: { upTo: 4, hit: -1 } }]);
  SimAbilities.refresh(state([u]));
  assert.equal(u.mods.hitMelee, 0);
  u.models[0].w = 4;
  SimAbilities.refresh(state([u]));
  assert.equal(u.mods.hitMelee, -1);
});

test('abilities: Lone Operative near friends comes and goes with them', () => {
  const u = unit('u', 'a', 10, [{ loneNear: { keyword: 'Infantry', range: 3 } }]),
    friend = unit('f', 'a', 14);
  SimAbilities.refresh(state([u, friend]));
  assert.equal(u.loneOperative, true);
  friend.pos.x = 30;
  SimAbilities.refresh(state([u, friend]));
  assert.equal(u.loneOperative, false);
});

test('abilities: mortal wounds after moving hit enemies in range on the roll', () => {
  const u = unit('u', 'a', 10, [{ mortals: { when: 'moved', range: 6, on: 4, damage: 2 } }]);
  const near = unit('near', 'b', 15),
    far = unit('far', 'b', 30),
    events = [];
  SimAbilities.strike(state([u, near, far], [4]), u, 'moved', events, ctx());
  assert.deepEqual([left(near), left(far)], [8, 10]);
  assert.equal(events.length, 1);
  SimAbilities.strike(state([u, near, far], [3]), u, 'moved', events, ctx());
  assert.equal(left(near), 8, 'a 3 does nothing');
});

test('abilities: charge bonus and re-roll', () => {
  const u = unit('u', 'a', 10, [{ charge: { bonus: 1, reroll: true } }]);
  assert.deepEqual(SimAbilities.chargeHelp(u), { bonus: 1, reroll: true });
  assert.equal(SimAbilities.chargeRoll(state([u], [1, 1, 5, 4]), u, 9), 10, 'fell short: rolled again');
  assert.equal(SimAbilities.chargeRoll(state([u], [5, 4, 1, 1]), u, 9), 10, 'made it: kept');
});

test('abilities: a model comes back once per battle', () => {
  const u = unit('u', 'a', 10, [{ returns: { on: 2, wounds: 3 } }]);
  u.models[0].w = 0;
  assert.equal(SimAbilities.returns(state([u], [2]), u, []), true);
  assert.equal(left(u), 3);
  u.models[0].w = 0;
  assert.equal(SimAbilities.returns(state([u], [6]), u, []), false, 'only once');
});

test('abilities: models return for enemy models destroyed, not against excluded targets', () => {
  const u = unit('u', 'a', 10, [{ returnsPerKill: { not: ['Vehicle'] } }], { n: 4, W: 1 });
  u.models.slice(1).forEach(m => (m.w = 0));
  SimAbilities.afterAttack(state([u]), u, unit('tank', 'b', 12, [], { kw: ['Vehicle'] }), 2, false, []);
  assert.equal(left(u), 1);
  SimAbilities.afterAttack(state([u]), u, unit('inf', 'b', 12), 2, false, []);
  assert.equal(left(u), 3);
});

test('abilities: Hazardous costs 3 mortal wounds on a Monster, 1 on others', () => {
  const groups = [{ count: 1, weapon: { flags: { hazardous: true } } }];
  const man = unit('man', 'a', 10),
    monster = unit('monster', 'a', 10, [], { kw: ['Monster'] });
  SimAbilities.hazard(state([man], [2]), man, groups, [], () => {});
  SimAbilities.hazard(state([monster], [1]), monster, groups, [], () => {});
  assert.deepEqual([left(man), left(monster)], [9, 7]);
});

test('abilities: Deadly Demise hurts everyone within 6" on a 6', () => {
  const u = unit('u', 'a', 10),
    friend = unit('f', 'a', 14),
    foe = unit('e', 'b', 16),
    far = unit('far', 'b', 40);
  u.demise = 2;
  SimAbilities.demise(state([u, friend, foe, far], [5]), u, [], () => {});
  assert.equal(left(friend), 10);
  SimAbilities.demise(state([u, friend, foe, far], [6]), u, [], () => {});
  assert.deepEqual([friend, foe, far].map(left), [8, 8, 10]);
});
