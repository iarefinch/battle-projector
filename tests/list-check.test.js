'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const ListGWApp = require('../js/list-gwapp.js');
const ListCheck = require('../js/list-check.js');
const Check = require('../js/datasheet-check.js');
const M = require('../js/datasheet-model.js');

const A = path.join(__dirname, '..', 'data', 'armies', 'test-legion');
const read = f => JSON.parse(fs.readFileSync(path.join(A, f), 'utf8'));
const army = read('army.json');
const datasheets = ['legion-captain.json', 'shield-wardens.json', 'siege-walker.json'].map(read);
const sample = () => ListGWApp.parse(fs.readFileSync(path.join(__dirname, '..', 'data', 'samples', 'test-legion.txt'), 'utf8'));

test('datasheet model: sizes, points and option limits', () => {
  const sw = datasheets[1];
  assert.deepEqual(M.range(sw), { min: 3, max: 10 });
  assert.equal(M.pointsFor(sw, 5), 100);
  assert.equal(M.pointsFor(sw, 7), null);
  const lance = sw.options[1];
  assert.equal(M.optionLimit(lance, 10, 9), 2, 'one per five models');
  assert.equal(M.optionLimit(lance, 3, 2), 0);
  assert.equal(M.limitText(lance), '1 per 5 models');
});

test('datasheet check: composition, loadout and options are checked', () => {
  const cat = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', 'rules', 'rules.json'), 'utf8'));
  const sw = JSON.parse(JSON.stringify(datasheets[1]));
  assert.deepEqual(Check.datasheet(sw, cat).errors, []);
  sw.composition.points.push({ models: 12, points: 200 });
  sw.loadout[0].gear.push('Laser sword');
  sw.options[0].profile = 'Nobody';
  const { errors } = Check.datasheet(sw, cat);
  assert.ok(errors.some(e => /allow 3–10/.test(e)));
  assert.ok(errors.some(e => /Laser sword/.test(e)));
  assert.ok(errors.some(e => /Nobody/.test(e)));
});

test('list check: the sample list against the test datasheets', () => {
  const r = ListCheck.check(sample(), { army, datasheets });
  assert.equal(r.total, 705);
  assert.equal(r.limit, 2000);
  assert.ok(r.units.every(u => u.ds), 'every unit has a datasheet');
  // Sample: an attached Shield Wardens squad of 5 at 100 pts with a plasma lance and a shock maul: legal.
  assert.deepEqual(r.units[1].issues, []);
  assert.ok(r.issues.some(i => /No warlord/.test(i)));
  assert.equal(r.units[1].carried['Plasma lance'], 1);
});

test('list check: points, sizes, options, enhancements and leaders', () => {
  const list = sample();
  list.units[0].warlord = true;
  list.units[0].enhancements = ['Test Banner'];
  list.units[0].points = 95; // 80 + the 15 pt enhancement, as the app counts it
  list.units[1].points = 90; // wrong for 5 models
  list.units[3].models[1].wargear = [{ count: 2, name: 'Plasma lance' }, { count: 2, name: 'Carbine' }, { count: 4, name: 'Combat blade' }];
  list.units[2].enhancements = ['Test Banner'];
  const r = ListCheck.check(list, { army, datasheets });
  assert.ok(r.units[1].issues.some(i => /says 100 pts/.test(i)));
  assert.ok(r.units[3].issues.some(i => /taken 2× but allowed 1×/.test(i)));
  assert.ok(r.units[2].issues.some(i => /Characters only/.test(i)));
  assert.ok(r.issues.some(i => /more than once/.test(i)));
  assert.ok(!r.issues.some(i => /warlord/i.test(i)));
  assert.equal(r.units[0].enhancementPoints, 15);
  assert.deepEqual(r.units[0].issues, [], 'enhancement points count in the unit');
  list.units[1].name = 'Siege Walker';
  const r2 = ListCheck.check(list, { army, datasheets });
  assert.ok(r2.units[0].issues.some(i => /Can't lead/.test(i)));
});

const ListBuild = require('../js/list-build.js');

test('list build: sizes, options and points from the datasheet', () => {
  const sw = datasheets[1];
  const u = ListBuild.unit(sw, { size: 10, options: [{ counts: [1] }, { n: 5 }] }); // new and old settings
  assert.equal(u.points, 190);
  assert.deepEqual(u.models.map(m => [m.count, m.name]), [[1, 'Warden Sergeant'], [9, 'Warden']]);
  const warden = u.models[1].wargear;
  assert.deepEqual(warden.find(g => g.name === 'Plasma lance'), { count: 2, name: 'Plasma lance' }, 'clamped to 2 per 10');
  assert.deepEqual(warden.find(g => g.name === 'Carbine'), { count: 7, name: 'Carbine' });
  assert.equal(u.models[0].wargear.find(g => g.name === 'Shock maul').count, 1);
  // A built unit passes the list checks, and its settings read back.
  assert.deepEqual(ListCheck.checkUnit(u, sw).issues, []);
  const back = ListBuild.fromUnit({ ...u, build: undefined }, sw);
  assert.deepEqual(back, { size: 10, options: [{ counts: [1] }, { counts: [2] }] });
  // Single-model units carry their wargear on the unit, like an app export.
  const cap = ListBuild.unit(datasheets[0], { enhancements: ['Test Banner'], enhancementPoints: 15, warlord: true });
  assert.equal(cap.points, 95);
  assert.deepEqual(cap.models, []);
  assert.equal(cap.wargear.length, 2);
});

test('list build: leaders join bodyguards and sections follow', () => {
  const units = [ListBuild.unit(datasheets[0]), ListBuild.unit(datasheets[1]), ListBuild.unit(datasheets[2])];
  ListBuild.regroup(units, { 0: 1 }, datasheets);
  assert.equal(units[0].group, units[1].group);
  assert.equal(units[0].attached.role, 'leader');
  assert.equal(units[1].attached.role, 'bodyguard');
  assert.equal(units[2].section, 'OTHER DATASHEETS');
  assert.deepEqual(ListBuild.leadsOf(units), { 0: 1 });
  assert.equal(ListGWApp.fielded({ units })[0].name, 'Legion Captain + Shield Wardens');
});

test('options: limits per unit size and each choice once', () => {
  // A made-up squad whose special weapons depend on its size, each weapon once.
  const ds = {
    id: 'test-legion/rot-squad',
    name: 'Rot Squad',
    keywords: ['Infantry'],
    profiles: [{ name: 'Rotter', M: 5, T: 5, Sv: 3, W: 2, Ld: 6, OC: 1 }],
    weapons: ['Gun', 'Spewer', 'Launcher', 'Flail'].map(name => ({ name, type: 'ranged', range: 12, A: 1, skill: 3, S: 4, AP: 0, D: 1 })),
    composition: { models: [{ profile: 'Rotter', min: 5, max: 10 }], points: [{ models: 5, points: 90 }, { models: 7, points: 125 }, { models: 10, points: 180 }] },
    loadout: [{ profile: 'Rotter', gear: ['Gun'] }],
    options: [
      { summary: 'Special weapons, each once', profile: 'Rotter', replace: ['Gun'], choices: [['Spewer'], ['Launcher'], ['Flail']], bySize: { 5: 1, 7: 2, 10: 3 }, unique: true },
    ],
  };
  const o = ds.options[0];
  assert.equal(M.optionLimit(o, 5), 1);
  assert.equal(M.optionLimit(o, 7), 2);
  assert.equal(M.optionLimit(o, 10), 3);
  assert.equal(M.limitText(o), '1 / 2 / 3 at 5 / 7 / 10 models, each choice once');
  const cat = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', 'rules', 'rules.json'), 'utf8'));
  assert.deepEqual(Check.datasheet(ds, cat).errors, []);
  assert.ok(Check.datasheet({ ...ds, options: [{ ...o, bySize: { 6: 1 } }] }, cat).errors.some(e => /isn't one of the unit sizes/.test(e)));

  // Builder: at 7 models two different weapons; asking for more is clamped, and duplicates drop to one.
  const u = ListBuild.unit(ds, { size: 7, options: [{ counts: [2, 1, 1] }] });
  assert.deepEqual(u.build.options[0].counts, [1, 1, 0]);
  assert.deepEqual(ListCheck.checkUnit(u, ds).issues, []);
  // A list that took the same weapon twice, or too many, is flagged.
  const bad = { name: 'Rot Squad', points: 125, modelCount: 7, models: [{ count: 7, name: 'Rotter', wargear: [{ count: 5, name: 'Gun' }, { count: 2, name: 'Spewer' }] }] };
  const issues = ListCheck.checkUnit(bad, ds).issues.join(' | ');
  assert.match(issues, /Spewer taken 2×, but each choice only once/);
  bad.modelCount = 5;
  bad.points = 90;
  bad.models[0].count = 5;
  bad.models[0].wargear = [{ count: 3, name: 'Gun' }, { count: 1, name: 'Spewer' }, { count: 1, name: 'Flail' }];
  assert.match(ListCheck.checkUnit(bad, ds).issues.join(), /taken 2× but allowed 1×/);
});

const Grants = require('../js/grants.js');

test('grants: leaders, bodyguards and enhancements give the right parts of a unit', () => {
  const D = path.join(__dirname, '..', 'data', 'armies', 'death-guard');
  const dg = f => JSON.parse(fs.readFileSync(path.join(D, f + '.json'), 'utf8'));
  const army = dg('army');
  const lead = name => ({ name, attached: { role: 'leader' }, group: 1 });
  const body = name => ({ name, attached: { role: 'bodyguard' }, group: 1 });
  // Biologus Putrifier + Plague Marines: Lethal Hits and crits on 5+ for everyone, the Putrifier too.
  const g1 = Grants.forGroup([{ unit: lead('Biologus Putrifier'), ds: dg('biologus-putrifier') }, { unit: body('Plague Marines'), ds: dg('plague-marines') }], { army });
  assert.equal(g1[1][0].from.name, 'Foul Infusion');
  assert.deepEqual(g1[1][0].rules, ['Lethal Hits']);
  assert.equal(g1[0].length, 1, 'the leader is part of the unit');
  // Lord of Contagion (with an enhancement) + Deathshroud.
  const lord = { ...lead('Lord of Contagion'), enhancements: ['Daemon Weapon of Nurgle'] };
  const g2 = Grants.forGroup([{ unit: lord, ds: dg('lord-of-contagion') }, { unit: body('Deathshroud Terminators'), ds: dg('deathshroud-terminators') }], {
    army,
    detachments: [army.detachments.find(d => d.name === 'Virulent Vectorium')],
  });
  const names = l => l.map(g => g.from.name).sort();
  assert.deepEqual(names(g2[0]), ['Daemon Weapon of Nurgle', 'Silent Bodyguard', 'Vector of Disease'], 'the Lord: his own enhancement, FNP from the bodyguard, his own aura');
  assert.deepEqual(names(g2[1]), ['Vector of Disease'], 'the bodyguard: only Vector of Disease');
  assert.equal(Grants.describe(g2[0].find(g => g.from.name === 'Silent Bodyguard')), 'Feel No Pain 4+');
  // On its own nothing is given to others.
  assert.deepEqual(Grants.forGroup([{ unit: { name: 'Lord of Contagion' }, ds: dg('lord-of-contagion') }], { army })[0], []);
  // Checks catch bad grants.
  assert.ok(Grants.check([{ to: 'everyone' }], 'x').length >= 2);
});

test('grants: the simulator uses granted keywords and critical hits', () => {
  const { loadLibraryFs } = require('../tools/lib/fs-library.js');
  const SimData = require('../js/sim/datasheets.js');
  const lib = loadLibraryFs();
  const list = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', 'armies', 'death-guard', 'lists', 'el-grande-americano.json'), 'utf8'));
  const a = SimData.buildArmy(lib, list, 'a');
  const pm = a.units.find(u => /Putrifier/.test(u.name));
  const plasma = pm.models.flatMap(m => m.weapons).find(w => /^Plasma gun/.test(w.name));
  assert.equal(plasma.flags.lethal, true, 'Foul Infusion gives the plasma gun Lethal Hits');
  assert.equal(plasma.flags.critHit, 5);
  const ds = a.units.find(u => /Deathshroud/.test(u.name));
  const reaper = ds.models.flatMap(m => m.weapons).find(w => /^Manreaper/.test(w.name));
  assert.ok(reaper.flags.sustained && reaper.flags.lance !== undefined ? true : reaper.flags.sustained, 'Vector of Disease gives Sustained Hits');
});

test('simulator: enhancements and gained unit rules apply to the models that gain them', () => {
  const { loadLibraryFs } = require('../tools/lib/fs-library.js');
  const SimData = require('../js/sim/datasheets.js');
  const list = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', 'armies', 'death-guard', 'lists', 'el-grande-americano.json'), 'utf8'));
  const unit = SimData.buildArmy(loadLibraryFs(), list, 'a').units.find(u => /Contagion/.test(u.name));
  const lord = unit.models.find(m => m.name === 'Lord of Contagion');
  const guard = unit.models.find(m => m.name !== 'Lord of Contagion');
  assert.equal(lord.fnp, 4, 'Silent Bodyguard gives the Lord Feel No Pain 4+');
  assert.equal(guard.fnp, null, "the Lord's Feel No Pain doesn't cover his bodyguard");
  assert.ok(lord.weapons.every(w => w.flags.critHit === 5), 'Daemon Weapon of Nurgle: melee crits on 5+');
  assert.ok(guard.weapons.every(w => !w.flags.critHit), 'the enhancement is his alone');
});
