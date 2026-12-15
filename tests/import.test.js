'use strict';
/**
 * Reading lists into datasheets (js/import/): New Recruit JSON and text, pasted stat tables, 40k app
 * exports, and filling the gaps of datasheets that are already there. The New Recruit fixtures are
 * invented (Test Legion) and follow its export layout; the 40k app one is a real export.
 */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const ListReader = require('../js/import/list-reader.js');
const SheetDraft = require('../js/import/sheet-draft.js');
const P = require('../js/import/sheet-parts.js');
const M = require('../js/datasheet-model.js');
const Check = require('../js/datasheet-check.js');
const SimData = require('../js/sim/datasheets.js');

const root = path.join(__dirname, '..');
const text = f => fs.readFileSync(path.join(root, f), 'utf8');
const json = f => JSON.parse(text(f));
const catalogue = json('data/rules/rules.json');
const ec = json('data/armies/emperors-children/army.json');
const read = (f, army) => ListReader.read(text(`tests/fixtures/${f}`), { catalogue, army });
const sheet = (r, name) => r.sheets.find(s => s.name === name);
const weapon = (ds, name) => ds.weapons.find(w => w.name === name);
const finish = ds =>
  SheetDraft.finish(ds, {
    slug: 'test-legion',
    faction: 'Test Legion',
    source: { checked: 'test', data: '' },
  });

test('parts: printed values become numbers', () => {
  assert.equal(P.number('5"'), 5);
  assert.equal(P.number('3+'), 3);
  assert.equal(P.number('−2'), -2);
  assert.equal(P.number('N/A'), undefined);
  assert.equal(P.dice('d6 + 1'), 'D6+1');
  assert.equal(P.dice('lots'), undefined);
  assert.equal(P.weaponName('➤ Plasma gun - standard'), 'Plasma gun – standard');
  assert.equal(P.modelName('Plague Marine w/ plasma gun'), 'Plague Marine');
  assert.equal(P.rule('anti-infantry 4+', catalogue).text, 'Anti-Infantry 4+');
});

test('New Recruit JSON: the army list', () => {
  const [l] = read('newrecruit-test-legion.json').lists;
  assert.equal(l.name, 'Wardens Forward');
  assert.equal(l.faction, 'Test Legion');
  assert.equal(l.points, 410);
  assert.deepEqual(
    l.detachments.map(d => d.name),
    ['Shield Wall'],
  );
  assert.equal(l.forceDisposition, 'Take and Hold');
  assert.deepEqual(l.battleSize, { name: 'Incursion', points: 1000 });
  assert.deepEqual(l.warnings, []);
  const [cap, five, ten] = l.units;
  assert.equal(cap.warlord, true);
  assert.deepEqual(cap.enhancements, ['Iron Halo']);
  assert.equal(cap.points, 100);
  assert.deepEqual(cap.wargear, [{ count: 1, name: 'Relic maul' }]);
  assert.deepEqual([five.modelCount, ten.modelCount], [5, 10]);
  // "Warden w/ carbine" and "Warden w/ flame projector" are one model type with mixed gear.
  const wardens = five.models.find(m => m.name === 'Warden');
  assert.equal(wardens.count, 4);
  const gear = Object.fromEntries(wardens.wargear.map(g => [g.name, g.count]));
  assert.deepEqual(gear, { Carbine: 3, 'Combat blade': 4, 'Flame projector': 1, 'Legion banner': 1 });
});

test('New Recruit JSON: complete datasheets, ready to simulate', () => {
  const r = read('newrecruit-test-legion.json');
  assert.equal(r.stats, true);
  assert.deepEqual(
    r.sheets.map(s => s.name),
    ['Legion Captain', 'Shield Wardens'],
  );
  const w = sheet(r, 'Shield Wardens');
  assert.deepEqual(w.profiles[0], { name: 'Warden Sergeant', M: 6, T: 4, Sv: 3, W: 2, Ld: 6, OC: 2, inv: 5 });
  assert.deepEqual(
    w.profiles.map(p => p.name),
    ['Warden Sergeant', 'Warden'],
  );
  assert.deepEqual(weapon(w, 'Flame projector'), {
    name: 'Flame projector',
    type: 'ranged',
    range: 12,
    A: 'D6+1',
    skill: null,
    S: 5,
    AP: -1,
    D: 1,
    keywords: ['Ignores Cover', 'Torrent', 'Anti-Infantry 4+'],
  });
  assert.ok(weapon(w, 'Arc pistol – standard') && weapon(w, 'Arc pistol – overload'));
  assert.deepEqual(w.rules, ['Deep Strike']);
  assert.deepEqual(w.wargear, ['Legion banner']);
  assert.deepEqual(w.composition.points, [
    { models: 5, points: 100 },
    { models: 10, points: 210 },
  ]);
  assert.deepEqual(w.composition.models, [
    { profile: 'Warden Sergeant', min: 1, max: 1 },
    { profile: 'Warden', min: 4, max: 9 },
  ]);
  const cap = sheet(r, 'Legion Captain');
  assert.deepEqual(
    cap.composition.points,
    [{ models: 1, points: 80 }],
    'the enhancement is not in the price',
  );
  assert.deepEqual(cap.leader.canLead, ['Shield Wardens', 'Siege Breakers']);
  assert.deepEqual(cap.rules, ['Leader', 'Feel No Pain 6+']);
  assert.ok(!cap.abilities.some(a => a.name === 'Iron Halo'), 'enhancements stay off the datasheet');
  for (const s of r.sheets) {
    const ds = finish(s);
    assert.deepEqual(M.gaps(ds), []);
    assert.equal(ds.draft, undefined);
    assert.deepEqual(Check.datasheet(ds, catalogue).errors, []);
  }
  const index = { factions: { 'test-legion': { name: 'Test Legion', units: ['a.json', 'b.json'] } } };
  const lib = SimData.makeLibrary(
    index,
    { 'test-legion/a.json': finish(r.sheets[0]), 'test-legion/b.json': finish(r.sheets[1]) },
    catalogue,
  );
  const built = SimData.buildArmy(lib, r.lists[0], 'a');
  assert.deepEqual([built.missing, built.warnings], [[], []]);
  assert.equal(built.units.length, 3);
});

test('New Recruit JSON: rules text is dropped, and things to check are said', () => {
  const r = read('newrecruit-test-legion.json');
  assert.doesNotMatch(JSON.stringify(r), /GW-RULES-TEXT|can be attached|Only against/);
  assert.ok(sheet(r, 'Shield Wardens').abilities.every(a => a.todo && a.summary === ''));
  assert.match(r.notes['Legion Captain'].join(), /invulnerable save has a condition/);
  assert.match(r.notes['Legion Captain'].join(), /Iron Halo/);
  assert.match(r.notes['Shield Wardens'].join(), /Legion Captain can lead it/);
  assert.match(r.notes['Shield Wardens'].join(), /Legion Doctrine/);
});

test('New Recruit text: list and outlines', () => {
  const r = read('newrecruit-wtc-full.txt');
  const [l] = r.lists;
  assert.deepEqual([l.faction, l.points, l.warnings], ['Test Legion', 200, []]);
  assert.equal(l.units[0].warlord, true);
  assert.deepEqual(l.units[0].enhancements, ['Iron Halo']);
  assert.deepEqual(
    l.units[1].models.map(m => [m.count, m.name]),
    [
      [1, 'Warden Sergeant'],
      [4, 'Warden'],
    ],
  );
  assert.deepEqual(l.units[1].models[1].wargear, [
    { count: 3, name: 'Carbine' },
    { count: 4, name: 'Combat blade' },
    { count: 1, name: 'Flame projector' },
  ]);
  assert.equal(r.stats, false);
  const compact = ListReader.read(
    '+ FACTION KEYWORD: Chaos - Death Guard\n+ TOTAL ARMY POINTS: 155pts\n\nChar1: 1x Typhus (90 pts): Lakrimae, Warlord\n10x Poxwalkers (65 pts): 10 with Improvised weapon',
  );
  assert.deepEqual(compact.lists[0].units[1].models, [
    { count: 10, name: 'Poxwalkers', wargear: [{ count: 10, name: 'Improvised weapon' }] },
  ]);
  assert.equal(compact.lists[0].units[0].warlord, true);
});

test('stat tables: rows with spaces, tabs or one cell per line', () => {
  const r = read('stat-tables.txt');
  assert.equal(r.faction, 'Test Legion');
  assert.deepEqual(
    r.sheets.map(s => s.name),
    ['Shield Wardens', 'Legion Captain'],
  );
  const w = sheet(r, 'Shield Wardens');
  assert.deepEqual(
    w.weapons.map(x => [x.name, x.type, x.A, x.skill, x.S, x.AP, x.D]),
    [
      ['Arc pistol – standard', 'ranged', 1, 3, 7, -2, 1],
      ['Flame projector', 'ranged', 'D6+1', null, 5, -1, 1],
      ['Carbine', 'ranged', 2, 3, 4, 0, 1],
      ['Combat blade', 'melee', 2, 3, 4, 0, 1],
    ],
  );
  assert.deepEqual(weapon(w, 'Flame projector').keywords, ['Ignores Cover', 'Torrent']);
  assert.equal(sheet(r, 'Legion Captain').profiles[0].inv, 4);
  assert.deepEqual(sheet(r, 'Legion Captain').keywords, ['Character', 'Infantry']);
});

test('stat tables: card titles in capitals name the unit', () => {
  const r = ListReader.read('100 pts WARDENS OF THE GATE\nWarden Sergeant 6" 4 3+ 3 6+ 2 32mm\nWarden (x4) 6" 4 3+ 2 6+ 2 5+ 32mm\nCarbine (x4) 24" 2 3+ 4 0 1', { catalogue });
  assert.deepEqual(r.sheets.map(s => [s.name, s.profiles.map(p => [p.name, p.inv])]), [['Wardens of the Gate', [['Warden Sergeant', undefined], ['Warden', 5]]]]);
});

test('40k app export: outlines with everything the list says, nothing guessed', () => {
  const r = read('gwapp-emperors-children.txt', ec);
  assert.equal(r.sheets.length, 10);
  const prince = sheet(r, 'Daemon Prince of Slaanesh with Wings');
  assert.deepEqual(
    prince.composition.points,
    [{ models: 1, points: 205 }],
    '220 less Empyric Suffusion (15)',
  );
  const inf = finish(sheet(r, 'Infractors'));
  assert.deepEqual(
    inf.weapons.map(w => w.name),
    ['Bolt pistol', 'Power sword', 'Duelling sabre', 'Rapture lash'],
  );
  assert.equal(inf.draft, true);
  const res = Check.datasheet(inf, catalogue);
  assert.deepEqual(res.errors, []);
  assert.match(res.notes[0], /unfinished: \d+ numbers still to fill in/);
  assert.deepEqual(sheet(r, 'Daemonettes').wargear, ['Daemonic Icon', 'Instrument of Chaos']);
});

test('unfinished datasheets are never simulated', () => {
  const r = read('gwapp-emperors-children.txt', ec);
  const files = {},
    units = [];
  r.sheets.forEach((s, i) => ((files[`emperors-children/${i}.json`] = finish(s)), units.push(`${i}.json`)));
  const lib = SimData.makeLibrary(
    { factions: { 'emperors-children': { name: "Emperor's Children", units } } },
    files,
    catalogue,
  );
  const built = SimData.buildArmy(lib, r.lists[0], 'a');
  assert.equal(built.units.length, 0);
  assert.equal(built.unfinished.length, 10);
  assert.deepEqual(built.missing, built.unfinished);
});

test('fill: an outline is completed by a later import', () => {
  const outline = finish(sheet(read('newrecruit-wtc-full.txt'), 'Shield Wardens'));
  assert.ok(M.gaps(outline).length > 0);
  const { ds, added } = SheetDraft.fill(
    outline,
    sheet(read('newrecruit-test-legion.json'), 'Shield Wardens'),
  );
  assert.deepEqual(M.gaps(ds), []);
  assert.equal(M.withStatus(ds).draft, undefined);
  assert.ok(!ds.weapons.some(w => w.name === 'Arc pistol'), 'the name-only pistol became its two profiles');
  assert.equal(ds.weapons.filter(w => w.name.startsWith('Arc pistol')).length, 2);
  assert.ok(added.includes('stat line for Warden'));
});

test('fill: one stat line for the whole unit gives every model type its numbers', () => {
  const outline = sheet(read('newrecruit-wtc-full.txt'), 'Shield Wardens');
  const { ds } = SheetDraft.fill(outline, sheet(read('stat-tables.txt'), 'Shield Wardens'));
  assert.deepEqual(
    ds.profiles.map(p => [p.name, p.W, p.inv]),
    [
      ['Warden Sergeant', 2, 5],
      ['Warden', 2, 5],
    ],
  );
});

test('fill: numbers and text already typed in always win, differences are reported', () => {
  const mine = json('data/armies/test-legion/shield-wardens.json');
  const before = JSON.stringify(mine);
  const theirs = JSON.parse(before);
  theirs.profiles[0].W = 9;
  theirs.weapons[0].S = 12;
  theirs.abilities = theirs.abilities.map(a => ({ name: a.name, summary: '', todo: true }));
  const { ds, added, differs } = SheetDraft.fill(mine, theirs);
  assert.equal(JSON.stringify(ds), before);
  assert.deepEqual(added, []);
  assert.equal(differs.length, 2);
});

test('combine: a dearer later copy becomes a price from that copy', () => {
  const list = {
    units: [1, 2, 3].map(i => ({
      name: 'Guard',
      points: i === 3 ? 160 : 150,
      enhancements: [],
      models: [{ count: 3, name: 'Guard', wargear: [] }],
      wargear: [],
    })),
  };
  const [ds] = SheetDraft.fromList(list);
  assert.deepEqual(ds.composition.points, [
    { models: 3, points: 150 },
    { models: 3, points: 160, from: 3 },
  ]);
});

test('reader: clear errors for things it cannot read', () => {
  assert.throws(() => ListReader.read(''), /Nothing to read/);
  assert.throws(() => ListReader.read('{"roster": {'), /not a New Recruit roster/);
  assert.throws(() => ListReader.read('hello'), /first line should be/);
  assert.throws(() => ListReader.lists('Carbine 24" 2 3+ 4 0 1'), /no army list/);
});

test('New Recruit web page: list and datasheets, enhancement and detachment recognised', () => {
  const army = {
    name: 'Test Legion',
    armyRules: [],
    detachments: [{ name: 'Shield Wall', rule: { name: 'Shield Doctrine' }, enhancements: [{ name: 'Iron Halo', points: 20 }] }],
  };
  const r = ListReader.read(text('tests/fixtures/newrecruit-page.html'), { catalogue, army, name: 'From a page' });
  const [l] = r.lists;
  assert.deepEqual([l.name, l.faction, l.points, l.warnings], ['From a page', 'Test Legion', 300, []]);
  assert.deepEqual(l.detachments.map(d => d.name), ['Shield Wall']);
  assert.deepEqual(l.units.map(u => [u.name, u.points, u.modelCount]), [
    ['Legion Captain', 100, 1],
    ['Shield Wardens', 100, 5], // one card with "x2" is two units
    ['Shield Wardens', 100, 5],
  ]);
  assert.deepEqual([l.units[0].warlord, l.units[0].enhancements], [true, ['Iron Halo']]);
  assert.deepEqual(l.units[0].wargear, [{ count: 1, name: 'Relic maul' }]);
  const [sgt, warden] = l.units[1].models;
  assert.deepEqual(sgt.wargear, [{ count: 2, name: 'Arc pistol' }, { count: 1, name: 'Combat blade' }]); // bundle in brackets
  assert.equal(warden.count, 4);
  const cap = sheet(r, 'Legion Captain'),
    w = sheet(r, 'Shield Wardens');
  assert.deepEqual(cap.composition.points, [{ models: 1, points: 80 }]);
  assert.deepEqual(cap.abilities.map(a => a.name), ['Rally Point']);
  assert.equal(cap.profiles[0].inv, 4);
  assert.deepEqual(w.profiles.map(p => [p.name, p.W]), [['Warden Sergeant', 3], ['Warden', 2]]);
  assert.ok(w.keywords.includes('Legion Allies') && !cap.keywords.includes('Test Legion'), 'allies keep their faction as a keyword');
  assert.deepEqual([weapon(w, 'Flame projector').skill, weapon(w, 'Carbine').type], [null, 'ranged']);
  assert.deepEqual(r.sheets.flatMap(M.gaps), []);
  assert.match(r.notes['Legion Captain'].join(), /Who it can lead/);
  assert.match(r.notes['Shield Wardens'].join(), /Legion banner: check its numbers/);
  assert.doesNotMatch(JSON.stringify(r), /GW-RULES-TEXT|Sustained Hits|not kept/);
  assert.throws(() => ListReader.read('<html><body>hi</body></html>'), /not a New Recruit list/);
});

test('both Love Starnesh lists build from the Emperor’s Children datasheets', () => {
  const dir = path.join(root, 'data/armies/emperors-children');
  const units = fs.readdirSync(dir).filter(f => f.endsWith('.json') && f !== 'army.json');
  const files = Object.fromEntries(units.map(f => [`emperors-children/${f}`, json(`data/armies/emperors-children/${f}`)]));
  const lib = SimData.makeLibrary({ factions: { 'emperors-children': { name: ec.name, units } } }, files, catalogue);
  for (const f of ['love-starnesh', 'love-starnesh-dec-2026']) {
    const built = SimData.buildArmy(lib, json(`data/armies/emperors-children/lists/${f}.json`), 'a');
    assert.deepEqual([built.missing, built.warnings, built.units.length], [[], [], 12]);
  }
});
