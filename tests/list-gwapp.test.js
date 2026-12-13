/**
 * Tests for js/list-gwapp.js against real 40k app exports in tests/fixtures/.
 * Run: node --test tests/
 */
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const P = require('../js/list-gwapp.js');

const fixture = name => fs.readFileSync(path.join(__dirname, 'fixtures', name), 'utf8');
const DG = fixture('gwapp-death-guard.txt');
const EC = fixture('gwapp-emperors-children.txt');

test('header: name, points, faction, detachment, force disposition, battle size, app version', () => {
  const l = P.parse(DG);
  assert.equal(l.name, '0.1.2.El Grande Americano');
  assert.equal(l.points, 1505);
  assert.equal(l.faction, 'Death Guard');
  assert.deepEqual(l.detachments, [{ name: 'Virulent Vectorium', points: 3 }]);
  assert.equal(l.forceDisposition, 'Take and Hold');
  assert.deepEqual(l.battleSize, { name: 'Strike Force', points: 2000 });
  assert.deepEqual(l.app, { version: 'v2.9.0', data: "v1'008" });
  assert.deepEqual(l.warnings, []);
});

test('units: points add up and sections are kept', () => {
  const l = P.parse(DG);
  assert.equal(l.units.length, 10);
  assert.equal(
    l.units.reduce((n, u) => n + u.points, 0),
    1505,
  );
  assert.deepEqual(
    [...new Set(l.units.map(u => u.section))],
    ['ATTACHED UNITS', 'CHARACTERS', 'OTHER DATASHEETS'],
  );
});

test('attached units: leader and bodyguard share a group', () => {
  const l = P.parse(DG);
  const loc = l.units.find(u => u.name === 'Lord of Contagion');
  const ds = l.units.find(u => u.name === 'Deathshroud Terminators');
  assert.equal(loc.group, 1);
  assert.equal(ds.group, 1);
  assert.deepEqual(loc.attached, { role: 'leader', note: 'Character' });
  assert.deepEqual(ds.attached, { role: 'bodyguard', note: '' });
  assert.deepEqual(l.units.find(u => u.name === 'Plague Marines').attached, {
    role: 'bodyguard',
    note: 'Battleline',
  });
  assert.equal(l.units.find(u => u.section === 'OTHER DATASHEETS' && u.name === 'Poxwalkers').group, null);
});

test('models, wargear, notes, enhancements and warlord', () => {
  const l = P.parse(DG);
  const ds = l.units.find(u => u.name === 'Deathshroud Terminators');
  assert.equal(ds.modelCount, 6);
  assert.deepEqual(
    ds.models.map(m => [m.count, m.name]),
    [
      [1, 'Deathshroud Champion'],
      [5, 'Deathshroud Terminator'],
    ],
  );
  assert.deepEqual(ds.models[0].wargear[0], { count: 1, name: 'Icon of Despair', note: 'Aura' });
  const loc = l.units.find(u => u.name === 'Lord of Contagion');
  assert.equal(loc.modelCount, 1);
  assert.deepEqual(loc.wargear, [{ count: 1, name: 'Manreaper' }]);
  assert.deepEqual(loc.enhancements, ['Daemon Weapon of Nurgle']);
  assert.equal(l.units.find(u => u.name === 'Mortarion').warlord, true);
  assert.equal(l.units.find(u => u.name === 'Foetid Bloat-Drone').wargear[1].count, 2);
});

test('second list: curly apostrophe faction, duplicate units, battleline section', () => {
  const l = P.parse(EC);
  assert.equal(l.faction, 'Emperor’s Children');
  assert.equal(l.points, 1500);
  assert.equal(l.units.filter(u => u.name === 'Lord Exultant').length, 2);
  assert.equal(l.units.find(u => u.name === 'Daemonettes').section, 'BATTLELINE');
  assert.equal(l.units.find(u => u.name === 'Noise Marines').modelCount, 6);
  assert.equal(l.units.find(u => u.name === 'Lucius the Eternal').warlord, true);
  assert.deepEqual(l.warnings, []);
});

test('several exports pasted together', () => {
  const all = P.parseAll(DG + '\n\n' + EC);
  assert.deepEqual(
    all.map(l => l.faction),
    ['Death Guard', 'Emperor’s Children'],
  );
});

test('indentation stripped by a chat app still reads', () => {
  const flat = DG.split('\n')
    .map(l => l.trimStart())
    .join('\n');
  const l = P.parse(flat);
  const pm = l.units.find(u => u.name === 'Plague Marines');
  assert.equal(pm.modelCount, 7);
  assert.equal(pm.models[1].wargear.length, 6);
  assert.deepEqual(l.warnings, []);
});

test('fielded: attached groups become one entry, leader first', () => {
  const f = P.fielded(P.parse(DG));
  assert.equal(f.length, 7);
  assert.deepEqual(f[0], {
    name: 'Lord of Contagion + Deathshroud Terminators',
    points: 425,
    units: f[0].units,
  });
});

test('checks: wrong total, cut-off export, not a list', () => {
  const wrong = DG.replace("(1'505 Points)", "(1'600 Points)");
  assert.match(P.parse(wrong).warnings.join(), /add up to 1505/);
  const cut = DG.split('Exported with')[0];
  assert.match(P.parse(cut).warnings.join(), /cut off/);
  assert.throws(() => P.parse('hello world'), /first line/);
  assert.equal(P.looksLike(DG), true);
  assert.equal(P.looksLike('hello'), false);
});

test('7 Dec list: a leader fielded on its own and a battleline section', () => {
  const l = P.parse(fixture('gwapp-2026-12-07-death-guard.txt'));
  assert.equal(l.points, 1490);
  assert.deepEqual(l.warnings, []);
  const bio = l.units.find(u => u.name === 'Biologus Putrifier');
  assert.equal(bio.section, 'CHARACTERS');
  assert.equal(bio.group, null);
  assert.equal(bio.attached, null);
  assert.equal(l.units.find(u => u.name === 'Plague Marines').section, 'BATTLELINE');
  assert.equal(P.fielded(l).length, 8);
});
