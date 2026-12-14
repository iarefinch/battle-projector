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
  const u = ListBuild.unit(sw, { size: 10, options: [{ n: 1 }, { n: 5 }] });
  assert.equal(u.points, 190);
  assert.deepEqual(u.models.map(m => [m.count, m.name]), [[1, 'Warden Sergeant'], [9, 'Warden']]);
  const warden = u.models[1].wargear;
  assert.deepEqual(warden.find(g => g.name === 'Plasma lance'), { count: 2, name: 'Plasma lance' }, 'clamped to 2 per 10');
  assert.deepEqual(warden.find(g => g.name === 'Carbine'), { count: 7, name: 'Carbine' });
  assert.equal(u.models[0].wargear.find(g => g.name === 'Shock maul').count, 1);
  // A built unit passes the list checks, and its settings read back.
  assert.deepEqual(ListCheck.checkUnit(u, sw).issues, []);
  const back = ListBuild.fromUnit({ ...u, build: undefined }, sw);
  assert.deepEqual(back, { size: 10, options: [{ n: 1, choice: 0 }, { n: 2, choice: 0 }] });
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
