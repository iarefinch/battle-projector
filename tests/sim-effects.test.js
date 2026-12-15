/**
 * Tests for army rules, detachment rules and stratagems in the simulator (js/sim/effects.js):
 * reading `sim` descriptions from army.json, statuses such as Afflicted, Command Points, secured
 * objectives, and the modifiers stratagems bring to combat.
 */
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const SimEffects = require('../js/sim/effects.js');
const SimCombat = require('../js/sim/combat.js');
const SimMission = require('../js/sim/mission.js');
const SimRng = require('../js/sim/rng.js');
const SimData = require('../js/sim/datasheets.js');
const SimEngine = require('../js/sim/engine.js');
const ListGWApp = require('../js/list-gwapp.js');
const { loadLibraryFs } = require('../tools/lib/fs-library.js');

const read = f => JSON.parse(fs.readFileSync(path.join(__dirname, '..', f), 'utf8'));
const DG = read('data/armies/death-guard/army.json');
const LIST = read('data/armies/death-guard/lists/el-grande-americano.json');

/** A small unit at a spot: `n` models with these stats. */
function unit(id, side, x, { n = 5, T = 4, Sv = 3, W = 1, OC = 2, kw = ['Infantry'], pts = 100 } = {}) {
  const models = Array.from({ length: n }, () => ({ name: 'M', profile: { M: 6, T, Sv, W, OC }, w: W, weapons: [] }));
  return { id, side, name: id, pts, kw: new Set(kw), models, r: 1, pos: { x, y: 22 }, baseMove: 6, move: 6, status: {}, mods: {} };
}
function state(units, fx) {
  units.filter(u => u.side === 'a').forEach(u => (u.armyFx = fx));
  return {
    units,
    round: 1,
    cfg: { ...SimMission.DEFAULTS },
    board: SimMission.OPEN_BOARD,
    obj: ['', '', '', '', ''],
    cp: { a: 0, b: 0 },
    secured: { a: [], b: [] },
    rangeBonus: { a: 0, b: 0 },
    stratsUsed: { a: [], b: [] },
    names: { a: 'A', b: 'B' },
    phaseFx: {},
  };
}

test('effects: army rule, chosen option, detachment rule and stratagems are read from army.json', () => {
  const fx = SimEffects.fromArmy(DG, LIST);
  assert.equal(fx.statuses[0].name, 'afflicted');
  assert.equal(fx.statuses[0].option, 'Skullsquirm Blight', 'no choice in the list: the first option');
  assert.equal(fx.statuses[0].effects.T, -1);
  assert.equal(fx.secure.from, 'Worldblight');
  assert.deepEqual(fx.stratagems.map(s => s.name).sort(), ['Creeping Blight', 'Disgustingly Resilient', 'Plaguesurge']);
  const picked = SimEffects.fromArmy(DG, { ...LIST, choices: { "Nurgle's Gift (Aura)": 'Rattlejoint Ague' } });
  assert.deepEqual(picked.statuses[0].effects, { T: -1, Sv: 1 });
  assert.equal(SimEffects.fromArmy(DG, { detachments: [] }).stratagems.length, 0, 'other detachments bring nothing');
});

test('effects: Afflicted reaches enemies within Contagion Range, which grows each round', () => {
  const fx = SimEffects.fromArmy(DG, LIST);
  const dg = unit('dg', 'a', 10),
    near = unit('near', 'b', 15), // 3" gap edge to edge
    far = unit('far', 'b', 18); // 6" gap
  const st = state([dg, near, far], fx);
  SimEffects.refresh(st);
  assert.ok(near.status.afflicted && !far.status.afflicted, 'round 1: 3"');
  assert.equal(near.mods.T, -1);
  st.round = 2;
  SimEffects.refresh(st);
  assert.ok(far.status.afflicted, 'round 2: 6"');
  assert.equal(SimCombat.toughness(near, near.mods.T), 3);
});

test('effects: Command Points, a secured objective and command stratagems', () => {
  const fx = SimEffects.fromArmy(DG, LIST);
  const dg = unit('dg', 'a', 30),
    foe = unit('foe', 'b', 37.5); // 5.5" gap: out of 3" range, inside 3" + 3" Plaguesurge
  const st = state([dg, foe], fx);
  st.obj = ['a', '', '', '', ''];
  st.cp = { a: 2, b: 0 };
  const events = [];
  SimEffects.newPhase(st);
  SimEffects.commandPhase(st, 'a', events);
  assert.deepEqual(st.secured.a, [0], 'Worldblight secures the held objective');
  assert.equal(st.cp.b, 1, 'both players gain 1 CP');
  assert.ok(st.stratsUsed.a.includes('Plaguesurge') && foe.status.afflicted, 'Plaguesurge reaches one more unit');
  assert.equal(st.cp.a, 1, '3 CP - 2 for Plaguesurge');
  // A secured objective stays on a tie.
  const ctl = SimMission.control(SimMission.OPEN_BOARD, [], ['a', '', '', '', ''], SimMission.DEFAULTS, st.secured);
  assert.equal(ctl[0], 'a');
});

test('effects: -1 Damage never goes below 1, re-rolls help, stratagems once per phase and paid for', () => {
  const fx = SimEffects.fromArmy(DG, LIST);
  const dg = unit('dg', 'a', 10, { pts: 200, n: 3, W: 3, T: 5, Sv: 2 }),
    foe = unit('foe', 'b', 14, { n: 10 });
  const st = state([dg, foe], fx);
  st.cp = { a: 4, b: 0 };
  SimEffects.newPhase(st);
  SimEffects.refresh(st);
  const big = { weapon: { name: 'Gun', type: 'ranged', range: 24, A: 6, skill: 3, S: 8, AP: -2, D: 2, flags: { anti: [], other: [] } }, count: 10 };
  const events = [];
  const mods = SimEffects.attackMods(st, foe, dg, 'shooting', [big], events);
  assert.equal(mods.damage, -1, 'Disgustingly Resilient on a valuable unit under heavy fire');
  assert.equal(st.cp.a, 2);
  SimEffects.attackMods(st, foe, dg, 'shooting', [big], events);
  assert.equal(st.cp.a, 2, 'not paid twice in one phase');
  // Damage 1 stays 1.
  const one = { ...big.weapon, D: 1, AP: -6 };
  const target = unit('t', 'b', 0, { n: 1, W: 10, Sv: 7 });
  const r = SimCombat.attack({ ...one, skill: 2, flags: { anti: [], other: [], torrent: true } }, 5, target, {
    rng: SimRng.create(1),
    distance: 1,
    mods: { damage: -1 },
  });
  assert.ok(r.lost >= 1, 'each unsaved wound still does 1');
  // Re-rolling hits and wounds can only help.
  const weak = { name: 'Pistol', type: 'ranged', range: 12, A: 1, skill: 4, S: 3, AP: 0, D: 1, flags: { anti: [], other: [] } };
  let plain = 0,
    rr = 0;
  for (let s = 1; s <= 200; s++) {
    plain += SimCombat.attack(weak, 10, unit('x', 'b', 0, { n: 30, Sv: 7 }), { rng: SimRng.create(s), distance: 5 }).lost;
    rr += SimCombat.attack(weak, 10, unit('x', 'b', 0, { n: 30, Sv: 7 }), {
      rng: SimRng.create(s),
      distance: 5,
      mods: { rerollHits: true, rerollWounds: true },
    }).lost;
  }
  assert.ok(rr > plain * 1.3, `re-rolls: ${rr} vs ${plain}`);
});

test('effects: a whole game with Death Guard uses its stratagems and stays reproducible', () => {
  const lib = loadLibraryFs();
  const a = SimData.buildArmy(lib, LIST, 'a').units;
  const b = SimData.buildArmy(lib, ListGWApp.parse(fs.readFileSync(path.join(__dirname, '..', 'data', 'samples', 'test-legion.txt'), 'utf8')), 'b').units;
  const play = seed => SimEngine.play({ board: SimMission.OPEN_BOARD, armies: { a, b }, seed, first: 'b' });
  const r1 = play(7),
    r2 = play(7);
  assert.deepEqual(r1.vp, r2.vp, 'same seed, same game');
  const used = new Set();
  for (let s = 1; s <= 40; s++) play(s).strats[0].forEach(x => used.add(x));
  assert.ok(used.has('Creeping Blight') && used.has('Plaguesurge'), [...used].join());
});

// ---------- Emperor's Children, Carnival of Excess ----------

const EC = read('data/armies/emperors-children/army.json');
const EC_LIST = read('data/armies/emperors-children/lists/love-starnesh-dec-2026.json');
const LOE = ['Infantry', 'Slaanesh', 'Legions of Excess'];
const KIDS = ['Infantry', 'Slaanesh'];
const plain = { anti: [], other: [] };
const ready = (units, cp = 5) => {
  const st = state(units, SimEffects.fromArmy(EC, EC_LIST));
  st.cp.a = cp;
  st.rng = SimRng.create(3);
  SimEffects.newPhase(st);
  SimEffects.refresh(st);
  return st;
};

test('carnival: both kinds of unit are Empowered within 6", and only as a mixed pair', () => {
  const kids = unit('kids', 'a', 10, { kw: KIDS }),
    daemon = unit('daemon', 'a', 18, { kw: LOE }), // 6" gap
    other = unit('other', 'a', 2, { kw: KIDS }), // near kids, 14" from the daemon
    foe = unit('foe', 'b', 20);
  ready([kids, daemon, other, foe]);
  assert.deepEqual([kids, daemon, other, foe].map(u => u.mods.sustained), [1, 1, 0, 0]);
  assert.deepEqual([kids.actsAfterAdvance, daemon.actsAfterAdvance], [true, false], 'Thrill Seekers: not the daemons');
});

test('carnival: gained Sustained Hits adds hits; a weapon that has it crits on 5+ instead', () => {
  const gun = flags => ({ name: 'Gun', type: 'melee', range: 0, A: 1, skill: 4, S: 4, AP: 0, D: 1, flags: { ...plain, ...flags } });
  const hits = (flags, sustained) =>
    SimCombat.attack(gun(flags), 6000, unit('t', 'b', 0, { n: 1 }), { rng: SimRng.create(5), distance: 0, mods: { sustained } }).hits / 6000;
  const near = (x, y) => assert.ok(Math.abs(x - y) < 0.03, `${x} vs ${y}`);
  near(hits({}, 0), 3 / 6);
  near(hits({}, 1), 4 / 6); // a 6 hits twice
  near(hits({ sustained: 1 }, 0), 4 / 6);
  near(hits({ sustained: 1 }, 1), 5 / 6); // 5s and 6s hit twice
});

test('carnival: a unit that Advanced cannot pick a target another unit already picked', () => {
  const one = unit('one', 'a', 10, { kw: KIDS }),
    two = unit('two', 'a', 14, { kw: KIDS }),
    foe = unit('foe', 'b', 20);
  const st = ready([one, two, foe]);
  SimEffects.pick(st, one, foe);
  assert.ok(SimEffects.mayPick(st, two, foe), 'no limit when it did not Advance');
  two.advanced = true;
  assert.ok(!SimEffects.mayPick(st, two, foe));
  one.advanced = true;
  assert.ok(SimEffects.mayPick(st, one, foe), 'its own target stays open');
  SimEffects.newPhase(st);
  assert.ok(SimEffects.mayPick(st, two, foe), 'a new phase starts fresh');
});

test('carnival: Uncanny Reactions only when shot at, and not when cover already gives -1', () => {
  const big = { weapon: { name: 'Gun', type: 'ranged', range: 24, A: 6, skill: 3, S: 8, AP: -2, D: 2, flags: plain }, count: 10 };
  const mods = (phase, cover) => {
    const kids = unit('kids', 'a', 10, { kw: KIDS, pts: 150 }),
      foe = unit('foe', 'b', 20);
    const st = ready([kids, foe]);
    return SimEffects.attackMods(st, foe, kids, phase, [big], [], cover).hit;
  };
  assert.equal(mods('shooting', false), -1);
  assert.equal(mods('shooting', true), 0);
  assert.equal(mods('fight', false), 0);
});

test('carnival: Sustained by Agony returns Daemonettes or heals one model, after an Emperor’s Children kill', () => {
  const setup = (kw, hurt, killerKw = KIDS) => {
    const killer = unit('killer', 'a', 10, { kw: killerKw }),
      daemon = unit('daemon', 'a', 14, { kw, n: 10, W: hurt.W || 1 });
    hurt.fn(daemon);
    const st = ready([killer, daemon, unit('foe', 'b', 11)]);
    SimEffects.afterKill(st, killer, 'fight', [], () => null);
    return { st, daemon };
  };
  const five = { fn: u => u.models.slice(0, 5).forEach(m => (m.w = 0)) };
  const back = setup([...LOE, 'Daemonettes'], five);
  const left = back.daemon.models.filter(m => m.w > 0).length;
  assert.ok(left >= 9 && left <= 10, `D3+3 of 5 lost come back: ${left}`);
  assert.equal(back.st.cp.a, 4);
  const heal = setup(LOE, { W: 18, fn: u => (u.models[0].w = 10) });
  assert.equal(heal.daemon.models[0].w, 13);
  assert.equal(setup(LOE, { W: 18, fn: u => (u.models[0].w = 17) }).st.cp.a, 5, 'not for a scratch');
  assert.equal(setup([...LOE, 'Daemonettes'], five, LOE).st.cp.a, 5, 'a daemon’s kill does not count');
});

test('carnival: Ecstatic Slaughter and Sycophantic Surge let the right units charge', () => {
  const killer = unit('killer', 'a', 10, { kw: LOE }),
    kids = unit('kids', 'a', 14, { kw: KIDS }),
    foe = unit('foe', 'b', 24);
  let st = ready([killer, kids, foe]);
  assert.deepEqual(SimEffects.afterKill(st, killer, 'fight', [], () => foe), { unit: kids, target: foe });
  st = ready([killer, kids, foe]);
  kids.fought = true;
  assert.equal(SimEffects.afterKill(st, killer, 'fight', [], () => foe), null, 'it could not fight again');
  // Surge: an Advanced daemon may charge only an enemy that Emperor's Children are engaged with.
  const daemon = unit('daemon', 'a', 10, { kw: LOE }),
    far = unit('far', 'b', 30);
  const friends = unit('friends', 'a', 20, { kw: KIDS }),
    near = unit('near', 'b', 23.5);
  daemon.advanced = true;
  st = ready([daemon, friends, near, far]);
  const choose = allow => [far, near].find(allow) || null;
  assert.equal(SimEffects.chargeStrat(st, daemon, choose, []), near);
  daemon.advanced = false;
  assert.equal(SimEffects.chargeStrat(st, daemon, choose, []), null, 'only needed after an Advance');
});

test('carnival: whole games use all four stratagems, stay reproducible and never overheal', () => {
  const lib = loadLibraryFs();
  const a = SimData.buildArmy(lib, EC_LIST, 'a').units;
  const b = SimData.buildArmy(lib, LIST, 'b').units;
  const play = seed => SimEngine.play({ board: SimMission.OPEN_BOARD, armies: { a, b }, seed, record: true });
  assert.deepEqual(play(7).vp, play(7).vp);
  const used = new Set();
  for (let s = 1; s <= 80; s++) {
    const r = play(s);
    r.strats[0].forEach(x => used.add(x));
    for (const f of r.frames) for (const u of r.units) assert.ok(f.units[u.id].w <= u.startW && f.units[u.id].m <= u.startM);
  }
  assert.deepEqual([...used].sort(), ['Ecstatic Slaughter', 'Sustained by Agony', 'Sycophantic Surge', 'Uncanny Reactions']);
});
