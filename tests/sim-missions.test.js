/**
 * Tests for Chapter Approved missions in the simulator: battlefield areas (js/sim/areas.js), the deck
 * file (data/missions/), primary scoring lines, secondary cards, the caps and whole games (js/sim/missions.js).
 */
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const SimAreas = require('../js/sim/areas.js');
const SimMissions = require('../js/sim/missions.js');
const SimMission = require('../js/sim/mission.js');
const SimRng = require('../js/sim/rng.js');
const SimData = require('../js/sim/datasheets.js');
const SimEngine = require('../js/sim/engine.js');
const ListGWApp = require('../js/list-gwapp.js');
const { loadLibraryFs } = require('../tools/lib/fs-library.js');

const read = f => JSON.parse(fs.readFileSync(path.join(__dirname, '..', f), 'utf8'));
const DECK = read('data/missions/chapter-approved-2026-27.json');
const BOARD = read('games/2026-12-07-death-guard-vs-emperors-children.json').board;
const TESTS = new Set(['moreObjectives', 'perObjective', 'perNonHome', 'nonHome', 'homeBonusPerNonHome', 'perNonHomeInEnemyTerritory', 'atLeast', 'central', 'enemyHome', 'centralAndExpansion', 'gained', 'killed', 'perKill', 'killedNearObjective', 'moreKillsThanLosses', 'condemnedKilled', 'quarters', 'noEnemyInTerritory']);

function unit(id, side, x, y, { n = 5, W = 1, OC = 2, kw = ['Infantry'], pts = 100 } = {}) {
  const models = Array.from({ length: n }, () => ({ name: 'M', profile: { M: 6, T: 4, Sv: 3, W, OC }, w: W, weapons: [] }));
  return { id, side, name: id, pts, kw: new Set(kw), models, r: 1, pos: { x, y } };
}
function state(units, board = BOARD) {
  return {
    units,
    board,
    round: 2,
    cfg: { ...SimMission.DEFAULTS },
    obj: board.objectives.map(() => ''),
    rng: SimRng.create(1),
    names: { a: 'A', b: 'B' },
    vp: { a: 0, b: 0 },
    primary: { a: 0, b: 0 },
    secondary: { a: 0, b: 0 },
    battleReady: { a: 0, b: 0 },
    cp: { a: 0, b: 0 },
  };
}

test('deck: 5 dispositions, 25 primaries, 18 secondaries; every simulated line uses a known test', () => {
  assert.equal(DECK.dispositions.length, 5);
  assert.equal(DECK.primaries.length, 25);
  assert.equal(DECK.secondaries.length, 18);
  for (const d of DECK.dispositions) assert.equal(DECK.primaries.filter(p => p.disposition === d).length, 5, d);
  for (const p of DECK.primaries)
    for (const l of p.score) if (l.sim !== false) assert.ok(TESTS.has(l.test), `${p.name}: ${l.test}`);
  assert.deepEqual(DECK.secondaries.filter(c => c.fixed).map(c => c.id).sort(), ['a-grievous-blow', 'assassination', 'bring-it-down', 'engage-on-all-fronts']);
});

test('areas: home, central and expansion objectives, territories and No Man\'s Land', () => {
  const A = SimAreas.of(BOARD);
  assert.deepEqual(A.roles.map(r => r.role), ['home', 'home', 'expansion', 'expansion', 'central', 'central']);
  assert.deepEqual(A.roles.map(r => r.side), ['a', 'b', 'a', 'b', 'a', 'b']);
  assert.equal(A.territory({ x: 5, y: 40 }), 'a');
  assert.equal(A.territory({ x: 55, y: 4 }), 'b');
  assert.ok(A.noMansLand({ x: 30, y: 22 }));
  assert.ok(!A.noMansLand({ x: 2, y: 42 }));
});

test('primary: Battlefield Dominance scores per objective, plus a bonus while holding home', () => {
  const st = state([]);
  SimMissions.setup(st, { deck: DECK, primary: { a: 'battlefield-dominance', b: 'meatgrinder' } });
  st.obj = ['a', '', 'a', '', 'a', 'b']; // home, own expansion, a central
  const events = [];
  SimMissions.turnStart(st, 'a');
  SimMissions.command(st, 'a', events);
  // 3 objectives x 3 VP + 2 non-home x 2 VP (home held) = 13
  assert.equal(st.primary.a, 13);
  assert.match(events.map(e => e.name).join(' | '), /score 9 primary.*score 4 primary/);
});

test('primary: the 15-per-round cap; end-of-battle VP ignores it, never the 45 total', () => {
  const st = state([]);
  SimMissions.setup(st, { deck: DECK, primary: { a: 'outmanoeuvre', b: 'outmanoeuvre' } });
  st.round = 4;
  st.obj = ['', 'a', 'a', 'a', 'a', 'a']; // enemy home + 4 others: 10 + 5 x 6 at end of turn
  SimMissions.turnStart(st, 'a');
  SimMissions.endOfTurn(st, 'a', []);
  assert.equal(st.primary.a, 15, 'capped at 15 in the round');
  st.primary.a = 42;
  st.ms.prim.a = DECK.primaries.find(p => p.id === 'punishment');
  st.round = 5;
  SimMissions.endOfBattle(st, []);
  assert.equal(st.primary.a, 45, 'enemy home at the end: 8, but only 3 left under 45');
  assert.equal(st.battleReady.a, 10);
});

test('secondaries: No Prisoners and Assassination score on kills, then are discarded', () => {
  const hero = unit('hero', 'b', 30, 22, { n: 1, W: 5, kw: ['Character', 'Infantry'] });
  const grunts = unit('grunts', 'b', 40, 22);
  const mine = unit('mine', 'a', 20, 22);
  const st = state([hero, grunts, mine]);
  SimMissions.setup(st, { deck: DECK, primary: { a: 'meatgrinder', b: 'meatgrinder' } });
  const card = id => DECK.secondaries.find(c => c.id === id);
  st.ms.active.a = [{ card: card('no-prisoners') }, { card: card('assassination') }];
  SimMissions.turnStart(st, 'a');
  hero.models[0].w = 0;
  grunts.models.forEach(m => (m.w = 0));
  SimMissions.onKill(st, hero, mine);
  SimMissions.onKill(st, grunts, mine);
  SimMissions.endOfTurn(st, 'a', []);
  assert.equal(st.ms.cardVp.a['No Prisoners'], 4, '2 kills x 2 VP');
  assert.equal(st.ms.cardVp.a.Assassination, 5);
  assert.equal(st.ms.active.a.length, 0, 'achieved cards are discarded');
});

test('secondaries: Fixed picks suit the enemy; cards that can\'t be scored are discarded for 1 CP', () => {
  const big = unit('big', 'b', 50, 10, { n: 1, W: 16, kw: ['Monster'] });
  const heroes = [20, 26, 32].map((y, i) => unit(`hero${i}`, 'b', 50, y, { n: 1, W: 5, kw: ['Character', 'Infantry'] }));
  const mine = unit('mine', 'a', 10, 30);
  const st = state([big, ...heroes, mine]);
  SimMissions.setup(st, { deck: DECK, primary: { a: 'meatgrinder', b: 'meatgrinder' }, secondary: { a: 'fixed', b: 'tactical' } });
  // Three characters (about 10 VP) beat Engage on All Fronts (about 8), which beats one big model (4).
  assert.deepEqual(st.ms.fixed.a.map(f => f.card.id).sort(), ['assassination', 'engage-on-all-fronts']);
  st.ms.active.b = [{ card: DECK.secondaries.find(c => c.id === 'plunder') }];
  SimMissions.turnStart(st, 'b');
  SimMissions.endOfTurn(st, 'b', []);
  assert.equal(st.cp.b, 1);
  assert.equal(st.ms.active.b.length, 0);
});

test('missions: whole games score within the caps and stay reproducible', () => {
  const lib = loadLibraryFs();
  const list = f => ListGWApp.parse(fs.readFileSync(path.join(__dirname, '..', 'data', 'samples', f), 'utf8'));
  const a = SimData.buildArmy(lib, list('test-legion.txt'), 'a').units;
  const b = SimData.buildArmy(lib, list('test-horde.txt'), 'b').units;
  const mission = { deck: DECK, primary: { a: 'inescapable-dominion', b: 'unstoppable-force' }, secondary: { a: 'tactical', b: 'fixed' } };
  const play = seed => SimEngine.play({ board: BOARD, armies: { a, b }, seed, first: 'a', mission });
  assert.deepEqual(play(11).vp, play(11).vp);
  for (let s = 1; s <= 30; s++) {
    const r = play(s);
    for (const k of [0, 1]) {
      assert.ok(r.primary[k] <= 45 && r.secondary[k] <= 45, `seed ${s}`);
      assert.equal(r.vp[k], r.primary[k] + r.secondary[k] + r.battleReady[k]);
    }
    assert.equal(r.mission.a.primary, 'Inescapable Dominion');
  }
  // Simple scoring is still there without a mission.
  const simple = SimEngine.play({ board: BOARD, armies: { a, b }, seed: 1, first: 'a' });
  assert.equal(simple.mission, null);
});

test('deployment: a crowded zone still places every unit (seed 188 of the 7 Dec armies once failed)', () => {
  const lib = loadLibraryFs();
  const g = read('games/2026-12-07-death-guard-vs-emperors-children.json');
  const armies = {};
  for (const s of ['a', 'b']) {
    const linked = g.units.filter(u => u.side === s && Array.isArray(u.list)).map(u => u.list);
    armies[s] = SimData.buildArmy(lib, g.sides[s].list, s, linked.length ? linked : undefined).units;
  }
  const mission = { deck: DECK, primary: { a: 'unstoppable-force', b: 'meatgrinder' } };
  const r = SimEngine.play({ board: g.board, armies, seed: 188, first: 'b', mission, record: true });
  assert.ok(r.rounds >= 1, 'the game is played through');
  assert.ok(r.units.every(u => u.pos && Number.isFinite(u.pos.x)), 'every unit has a spot');
});
