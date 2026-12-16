/**
 * Tests for recording a game at the table: the dice helper (js/record/attack.js) and the recording that
 * builds a game file phase by phase (js/record/session.js).
 */
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const RecordAttack = require('../js/record/attack.js');
const RecordSession = require('../js/record/session.js');
const SimData = require('../js/sim/datasheets.js');
const SimMission = require('../js/sim/mission.js');
const BattleFormat = require('../js/format.js');
const { loadLibraryFs } = require('../tools/lib/fs-library.js');

const read = f => JSON.parse(fs.readFileSync(path.join(__dirname, '..', f), 'utf8'));
const LIB = loadLibraryFs();
const GAME = read('games/2026-12-07-death-guard-vs-emperors-children.json');
const build = (list, side) => SimData.buildArmy(LIB, list, side).units;
const DG = () => build(read('data/armies/death-guard/lists/el-grande-americano.json'), 'a');
const EC = () => build(GAME.sides.b.list, 'b');

test('attack plan: dice, rolls needed and weapon rules come from the datasheets', () => {
  const pm = DG().find(u => /Plague Marines/.test(u.name));
  const nm = EC().find(u => /Noise Marines/.test(u.name));
  const bolt = RecordAttack.plan(pm, nm, 'Boltgun');
  assert.deepEqual(bolt.attacks, { n: 6 }, '3 boltguns, 2 attacks each');
  assert.equal(bolt.hit.need, 3);
  assert.equal(bolt.hit.crit, 5, "Foul Infusion from the Putrifier: crits on 5+");
  assert.ok(bolt.hit.lethal);
  const spewer = RecordAttack.plan(pm, nm, 'Plague spewer');
  assert.ok(spewer.hit.auto, 'Torrent');
  assert.equal(spewer.wound.crit, 2, 'Anti-Infantry 2+');
  assert.match(spewer.attacks.dice, /D6/);
  const plasma = RecordAttack.plan(pm, nm, 'Plasma gun – standard', { halfRange: true });
  assert.deepEqual(plasma.attacks, { n: 4 }, 'Rapid Fire 1 at half range');
});

test('allocation: wounded models first, extra damage lost, mortal wounds spill, Feel No Pain', () => {
  const nm = EC().find(u => /Noise Marines/.test(u.name));
  const W = nm.models.find(m => !m.leader).profile.W;
  const r = RecordAttack.allocate(nm, [1, 1, 99]);
  assert.equal(r.lost, 1, 'one model takes all three');
  assert.equal(r.dealt, W);
  const px = DG().find(u => u.name === 'Poxwalkers');
  const m = RecordAttack.allocate(px, [], { mortal: 5, fnpSaved: 2 });
  assert.equal(m.lost, 3, '5 mortal wounds, 2 ignored, one wound per Poxwalker');
});

test('session: deploy, move, shoot, kill and phases make a valid game file', () => {
  const a = DG(),
    b = EC();
  
  const rec = RecordSession.create({
    id: 'test-record',
    title: 'Death Guard vs Emperor\'s Children',
    date: '2026-12-16',
    board: GAME.board,
    first: 'a',
    sides: { a: { player: 'Me', list: read('data/armies/death-guard/lists/el-grande-americano.json'), units: a }, b: { player: 'Him', list: GAME.sides.b.list, units: b } },
  });
  const ids = rec.game.units.map(u => u.id);
  // The built units by token id, for profiles (the page keeps the same map).
  const all = [...a, ...b];
  const built = Object.fromEntries(rec.game.units.map((u, i) => [u.id, all[i]]));
  assert.ok(ids.includes('TYP') && ids.includes('INFA') && ids.includes('INFB'), ids.join());
  RecordSession.place(rec, 'MOR', { x: 10, y: 30 });
  RecordSession.place(rec, 'PX', 'reserve');
  RecordSession.place(rec, 'LUC', { x: 50, y: 10 });
  assert.equal(rec.game.frames[0].units.PX.r, 1, 'Poxwalkers in reserve');
  let at = RecordSession.next(rec);
  assert.deepEqual([at.round, at.turn, at.phase], [1, 'a', 'Command']);
  RecordSession.next(rec); // Movement
  RecordSession.move(rec, 'MOR', { x: 16, y: 28 });
  RecordSession.move(rec, 'MOR', { x: 20, y: 26 });
  const moves = rec.game.frames.at(-1).events.filter(e => e.k === 'move');
  assert.equal(moves.length, 1, 'dragging again updates the same move');
  assert.deepEqual(moves[0].from, [10, 30]);
  assert.deepEqual(moves[0].to, [20, 26]);
  RecordSession.next(rec); // Shooting
  const luc = rec.game.units.find(u => u.id === 'LUC');
  const res = RecordSession.attack(rec, { u: 'MOR', t: 'LUC', weapon: 'Lantern', kind: 'shoot', damages: Array(10).fill(3) }, built);
  assert.ok(res.destroyed);
  const f = rec.game.frames.at(-1);
  assert.equal(f.units.LUC.w, 0);
  assert.ok(f.events.some(e => e.k === 'kill' && e.u === 'LUC'));
  RecordSession.score(rec, [5, 0]);
  for (let i = 0; i < 8; i++) at = RecordSession.next(rec); // Charge, Fight, then all five of side b
  assert.deepEqual([at.round, at.turn, at.phase], [2, 'a', 'Command'], 'after both turns: round 2');
  const game = RecordSession.toGame(rec);
  const v = BattleFormat.validate(game);
  assert.deepEqual(v.errors, []);
  assert.equal(game.meta.result.winner, 'a');
  assert.ok(luc.w > 0);
});

test('groups: who can lead whom comes from the datasheets; choices make the fielded units', () => {
  const RecordGroups = require('../js/record/groups.js');
  const list = read('data/armies/death-guard/lists/el-grande-americano.json');
  const sheets = fs.readdirSync(path.join(__dirname, '..', 'data', 'armies', 'death-guard')).filter(f => f.endsWith('.json') && f !== 'army.json').map(f => read(`data/armies/death-guard/${f}`));
  const opts = RecordGroups.options(list, sheets);
  const typhus = opts.find(o => o.name === 'Typhus');
  assert.deepEqual(
    [...new Set(typhus.can.map(j => list.units[j].name))].sort(),
    ['Deathshroud Terminators', 'Poxwalkers'],
    'Typhus: the units his datasheet allows',
  );
  assert.ok(!opts.some(o => o.name === 'Mortarion'), 'Mortarion leads no one');
  const def = RecordGroups.defaults(list);
  const g = RecordGroups.groups(list, def);
  assert.equal(g.flat().length, list.units.length, 'every entry once');
  const ty = list.units.findIndex(u => u.name === 'Typhus');
  assert.ok(g.some(x => x.length === 2 && x.includes(ty)), 'Typhus joins a unit by default');
  assert.ok(RecordGroups.groups(list, {}).every(x => x.length === 1), 'no choices: everyone alone');
});
