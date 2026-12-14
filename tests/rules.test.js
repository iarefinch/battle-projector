/**
 * Tests for the rules catalogue (js/rules.js, data/rules/rules.json), the shared checks
 * (js/datasheet-check.js) and how unit rules reach the simulator.
 */
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const Rules = require('../js/rules.js');
const Check = require('../js/datasheet-check.js');
const SimData = require('../js/sim/datasheets.js');
const SimRng = require('../js/sim/rng.js');
const SimCombat = require('../js/sim/combat.js');
const CAT = require('../data/rules/rules.json');

test('the catalogue is valid and every rule matches its own example', () => {
  assert.deepEqual(Check.catalogue(CAT).errors, []);
  for (const r of CAT.rules) if (r.example) assert.equal(Rules.parse(r.example, CAT).id, r.id, r.example);
});

test('parse: values, dice, keywords, case and unknown rules', () => {
  assert.deepEqual(Rules.parse('Feel No Pain 4+', CAT), {
    id: 'feel-no-pain',
    text: 'Feel No Pain 4+',
    value: 4,
  });
  assert.equal(Rules.parse('sustained hits d3', CAT).value, 'D3');
  assert.deepEqual(Rules.parse('Anti-Monster 2+', CAT), {
    id: 'anti',
    text: 'Anti-Monster 2+',
    keyword: 'Monster',
    value: 2,
  });
  assert.equal(Rules.parse('Rapid Fire D6+1', CAT).value, 'D6+1');
  assert.equal(Rules.parse('Made Up Rule', CAT).id, null);
});

test('format writes a rule back as it appears on datasheets', () => {
  assert.equal(Rules.format(Rules.byId(CAT, 'feel-no-pain'), { value: 5 }), 'Feel No Pain 5+');
  assert.equal(Rules.format(Rules.byId(CAT, 'anti'), { keyword: 'Vehicle', value: 3 }), 'Anti-Vehicle 3+');
});

test('a new rule added to the catalogue is recognised by its pattern', () => {
  const cat = {
    rules: [
      ...CAT.rules,
      {
        id: 'deep-rot',
        name: 'Deep Rot',
        pattern: 'Deep Rot {n}+',
        appliesTo: 'unit',
        param: 'roll',
        summary: 'Test.',
        sim: 'not yet',
      },
    ],
  };
  assert.deepEqual(Check.catalogue(cat).errors, []);
  assert.equal(Rules.parse('Deep Rot 5+', cat).id, 'deep-rot');
  const bad = { rules: [...cat.rules, { ...cat.rules.at(-1) }] };
  assert.match(Check.catalogue(bad).errors.join(), /used twice/);
});

const unit = extra => ({
  id: 'test-legion/check-me',
  name: 'Check Me',
  profiles: [{ name: 'Model', M: 6, T: 4, Sv: 3, W: 2, Ld: 6, OC: 1 }],
  weapons: [
    {
      name: 'Gun',
      type: 'ranged',
      range: 24,
      A: 'D6',
      skill: 3,
      S: 4,
      AP: -1,
      D: 1,
      keywords: ['Lethal Hits'],
    },
  ],
  abilities: [],
  rules: [],
  ...extra,
});

test('datasheet check: clean sheet, broken numbers, unknown and unsimulated rules', () => {
  // A sheet without unit sizes is fine, with a note that lists can't check its points.
  assert.deepEqual(Check.datasheet(unit(), CAT), {
    errors: [],
    notes: ["no unit sizes or points yet: army lists can't check this unit's points"],
  });
  const broken = unit({
    weapons: [{ name: 'Gun', type: 'ranged', range: 0, A: 'lots', skill: 9, S: 4, AP: 2, D: 1 }],
  });
  const e = Check.datasheet(broken, CAT).errors.join(' | ');
  assert.match(e, /need a range/);
  assert.match(e, /"lots"/);
  assert.match(e, /BS\/WS/);
  assert.match(e, /AP/);
  const n = Check.datasheet(unit({ rules: ['Deadly Demise D3', 'Glorious Thing'] }), CAT).notes.join(' | ');
  assert.match(n, /doesn't apply it yet/);
  assert.match(n, /isn't in the rules catalogue/);
  assert.match(Check.datasheet(unit({ abilities: [{ name: 'X' }] }), CAT).errors.join(), /own words/);
});

test('unit flags: rules on the unit and rules granted by abilities', () => {
  const f = SimData.unitFlags(
    unit({
      rules: ['Stealth', 'Feel No Pain 6+'],
      abilities: [{ name: 'A', summary: 's', rules: ['Feel No Pain 4+', 'Fights First'] }],
    }),
    CAT,
  );
  assert.equal(f.fnp, 4);
  assert.equal(f.stealth, true);
  assert.equal(f.fightsFirst, true);
  assert.equal(f.loneOperative, false);
});

test('Stealth makes ranged attacks hit less often', () => {
  const mk = stealth => ({
    kw: new Set(),
    fnp: null,
    stealth,
    models: Array.from({ length: 40 }, () => ({ profile: { T: 3, Sv: 7, W: 1 }, w: 1, leader: false })),
  });
  const w = {
    name: 'g',
    type: 'ranged',
    range: 24,
    A: 1,
    skill: 4,
    S: 4,
    AP: 0,
    D: 1,
    flags: SimData.weaponFlags([], CAT),
  };
  const run = stealth => {
    const rng = SimRng.create(11);
    let n = 0;
    for (let i = 0; i < 2000; i++) n += SimCombat.attack(w, 10, mk(stealth), { rng, distance: 10 }).lost;
    return n / 20000;
  };
  assert.ok(run(true) < run(false) * 0.8);
  assert.ok(SimCombat.expected(w, 1, mk(true)) < SimCombat.expected(w, 1, mk(false)));
});
