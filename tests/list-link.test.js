/**
 * Tests for js/list-link.js (game unit ↔ army list links) and the link checks in js/format.js.
 * Uses the 7 Dec game, whose characters joined different units on the table than in the export.
 */
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const L = require('../js/list-link.js');
const F = require('../js/format.js');

const fresh = () =>
  JSON.parse(JSON.stringify(require('../games/2026-12-07-death-guard-vs-emperors-children.json')));
const names = (g, side, ix) => ix.map(i => g.sides[side].list.units[i].name);

test('every unit on both sides links, each list entry used once', () => {
  const g = fresh();
  for (const side of ['a', 'b']) {
    const r = L.suggest(g, side);
    assert.deepEqual(r.unmatched, []);
    assert.deepEqual(r.unused, []);
  }
});

test('leaders joined on the table are matched with their unit', () => {
  const g = fresh();
  const a = L.suggest(g, 'a').links,
    b = L.suggest(g, 'b').links;
  assert.deepEqual(names(g, 'a', a.PM).sort(), ['Biologus Putrifier', 'Plague Marines']);
  assert.deepEqual(names(g, 'a', a.TYP).sort(), ['Poxwalkers', 'Typhus']);
  assert.deepEqual(names(g, 'b', b.INFA).sort(), ['Infractors', 'Lord Exultant']);
  assert.deepEqual(names(g, 'b', b.INFB).sort(), ['Infractors', 'Lord Exultant']);
  assert.deepEqual(names(g, 'b', b.NM).sort(), ['Lord Kakophonist', 'Noise Marines']);
});

test('a side without a list matches nothing', () => {
  const g = fresh();
  delete g.sides.a.list;
  assert.equal(L.suggest(g, 'a').unmatched.length, 7);
});

test('name matching folds plurals and ignores numbers', () => {
  assert.equal(L.nameMatches('Deathshroud Terminators', 'Lord of Contagion + 6 Deathshroud'), true);
  assert.equal(L.nameMatches('Foetid Bloat-Drone', 'Foetid Bloat-drone'), true);
  assert.equal(L.nameMatches('Seekers', 'Fiends'), false);
});

test('validator: the saved links are clean; reused or broken links are reported', () => {
  const g = fresh();
  assert.deepEqual(F.validate(g).errors, []);
  const pm = g.units.find(u => u.id === 'PM'),
    px = g.units.find(u => u.id === 'PX');
  px.list = [pm.list[0]];
  assert.match(F.validate(g).errors.join(), /already linked/);
  px.list = [99];
  assert.match(F.validate(g).errors.join(), /no list entry 99/);
});
