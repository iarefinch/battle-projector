'use strict';
/**
 * The datasheet card (js/datasheet-card.js, a page script) and the list order (js/list-order.js):
 * what a list shows and leaves out, gained abilities, dice-roll tables, and the default unit order.
 */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const Rules = require('../js/rules.js');
const Grants = require('../js/grants.js');
const DatasheetModel = require('../js/datasheet-model.js');
const ListOrder = require('../js/list-order.js');

const root = path.join(__dirname, '..');
const json = f => JSON.parse(fs.readFileSync(path.join(root, f), 'utf8'));
const DG = f => json(`data/armies/death-guard/${f}.json`);
const catalogue = json('data/rules/rules.json');

// The card is a page script: run it with its globals.
const ctx = vm.createContext({ Rules, Grants, DatasheetModel });
vm.runInContext(`${fs.readFileSync(path.join(root, 'js/datasheet-card.js'), 'utf8')}\nthis.DatasheetCard = DatasheetCard;`, ctx);
const Card = ctx.DatasheetCard;

const group = (...names) => names.map(n => ({ unit: { name: DG(n).name }, ds: DG(n) }));
const gainedFor = entries => Grants.forGroup(entries, { army: DG('army'), detachments: [] });

test('card: list mode leaves out points and unit building; no sources anywhere', () => {
  const pm = DG('plague-marines');
  const full = Card.html(pm, { catalogue });
  const list = Card.html(pm, { catalogue, list: true });
  assert.match(full, /ds-points/);
  assert.match(full, /Wargear options/);
  assert.doesNotMatch(list, /ds-points|Wargear options|Equipped with|Can lead/);
  assert.doesNotMatch(full + list, /Checked against|class="src"|What these rules do/);
  assert.match(list, /Unit Abilities/);
});

test('card: a leader giving an ability is highlighted, not marked as gained', () => {
  const entries = group('typhus', 'poxwalkers');
  const g = gainedFor(entries);
  const typhus = Card.html(entries[0].ds, { catalogue, granted: g[0], attached: true, list: true });
  assert.match(typhus, /class="active"><b>The Destroyer Hive/);
  assert.doesNotMatch(typhus, /class="gained"/);
  const pox = Card.html(entries[1].ds, { catalogue, granted: g[1], attached: true, list: true });
  // The -1 to hit is a general ability: in Abilities, marked, with its source; not under the weapons.
  assert.match(pox, /<li class="gained"><b>✦ The Destroyer Hive/);
  assert.doesNotMatch(pox, /ds-gained/);
});

test('card: weapon rules gained show on the weapons and in Unit Abilities, starred', () => {
  const entries = group('biologus-putrifier', 'plague-marines');
  const pm = Card.html(entries[1].ds, { catalogue, granted: gainedFor(entries)[1], attached: true, list: true });
  assert.match(pm, /class="tag rule granted"[^>]*>✦ Lethal Hits/);
  assert.match(pm, /Crits on 5\+/);
});

test('card: choices and dice rolls become a table and key numbers stand out', () => {
  const html = Card.html(DG('typhus'), { catalogue });
  assert.match(html, /<table class="ds-table">/);
  assert.match(html, /<th scope="row" class="short">2–5<\/th><td>The target suffers <b>D6<\/b> <b>mortal wounds<\/b>/);
  assert.match(Card.html(DG('mortarion'), { catalogue }), /<th scope="row">Boon of Death<\/th>/);
  assert.match(html, /<b>18&quot;<\/b>/);
});

test('list order: supreme commander, warlord, characters, battleline, vehicles, others', () => {
  const g = (name, extra = {}) => ({ entries: [{ unit: { name, ...extra.unit }, ds: { keywords: extra.kw || [], abilities: extra.ab || [] } }] });
  const groups = [
    g('Drone', { kw: ['Vehicle'] }),
    g('Squad', { kw: ['Infantry', 'Battleline'] }),
    g('Hero', { kw: ['Character'] }),
    g('Boss', { kw: ['Character'], unit: { warlord: true } }),
    g('Big Daemon', { kw: ['Character', 'Monster'], ab: [{ name: 'Supreme Commander' }] }),
    g('Others', { kw: ['Infantry'] }),
    { entries: [...g('Leader', { kw: ['Character'] }).entries, ...g('Guards', { kw: ['Infantry'] }).entries] },
  ];
  const names = ListOrder.sort(groups).map(x => x.key);
  assert.deepEqual(names, ['Big Daemon', 'Boss', 'Leader+Guards', 'Hero', 'Squad', 'Drone', 'Others']);
  assert.equal(ListOrder.label(groups[4].entries), 'Supreme Commander');
  assert.equal(ListOrder.label(groups[3].entries), 'Warlord');
  // A saved order wins; groups it doesn't know go after it.
  assert.deepEqual(ListOrder.sort(groups, ['Others', 'Drone']).map(x => x.key).slice(0, 3), ['Others', 'Drone', 'Big Daemon']);
  // Two groups with the same units get different keys.
  const twice = ListOrder.sort([g('Pox'), g('Pox')]).map(x => x.key);
  assert.deepEqual(twice, ['Pox', 'Pox#2']);
});

test('game snapshot: a game keeps the datasheets, detachment and rules it was played with', () => {
  const GameSnapshot = require('../js/game-snapshot.js');
  const game = json('games/2026-12-07-death-guard-vs-emperors-children.json');
  const snap = game.sides.a.snapshot;
  assert.ok(snap, 'the 7 Dec game has a Death Guard snapshot');
  assert.equal(game.sides.b.snapshot.datasheets.length, 10, "and one for Emperor's Children");
  assert.equal(GameSnapshot.datasheet(game.sides.b.snapshot, 'Noise Marines').composition.points[0].points, 160);
  // Every list entry finds its datasheet in the snapshot.
  for (const u of game.sides.a.list.units) assert.ok(GameSnapshot.datasheet(snap, u.name), u.name);
  assert.deepEqual(snap.army.detachments.map(d => d.name), ['Virulent Vectorium']);
  assert.ok(snap.datasheets.every(d => !d.source), 'sources are not copied');
  assert.ok(GameSnapshot.catalogue(snap).rules.some(r => r.id === 'lethal-hits'));
  // Played before the 9 Dec 2026 update: the game keeps its own points while the library moves on.
  assert.equal(GameSnapshot.datasheet(snap, 'Typhus').composition.points[0].points, 90);
  assert.equal(DG('typhus').composition.points[0].points, 105);

  // Later changes to the library don't reach a taken snapshot, and add() keeps an existing one.
  const typhus = DG('typhus');
  const fresh = GameSnapshot.take({ list: game.sides.a.list, datasheets: [typhus], army: DG('army'), catalogue, date: '2026-12-15' });
  typhus.composition.points[0].points = 999;
  assert.equal(GameSnapshot.datasheet(fresh, 'Typhus').composition.points[0].points, 105);
  const g2 = { sides: { a: { list: game.sides.a.list, snapshot: fresh } } };
  assert.deepEqual(GameSnapshot.add(g2, { datasheetsFor: () => [typhus], armyFor: () => null, catalogue, date: 'x' }), []);
  assert.equal(g2.sides.a.snapshot, fresh);
});

test('unit labels: from datasheets, Epic Hero leaders, bodyguards, repeats lettered', () => {
  const UnitLabels = require('../js/unit-labels.js');
  assert.equal(UnitLabels.base([{ ds: DG('mortarion') }]), 'MOR');
  assert.equal(UnitLabels.base([{ ds: DG('typhus') }, { ds: DG('poxwalkers') }]), 'TYP', 'Epic Hero leader');
  assert.equal(UnitLabels.base([{ ds: DG('lord-of-contagion') }, { ds: DG('deathshroud-terminators') }]), 'DS', 'bodyguard');
  assert.equal(UnitLabels.base([{ ds: DG('plague-marines') }, { ds: DG('biologus-putrifier') }]), 'PM', 'leader listed second');
  assert.deepEqual(UnitLabels.assign(['INF', 'PX', 'INF', 'MOR']), ['INF-A', 'PX', 'INF-B', 'MOR']);
  assert.equal(UnitLabels.abbr(null, 'Foetid Bloat-drone'), 'FBD');
  // Every real datasheet sets a valid label.
  for (const army of ['death-guard', 'emperors-children'])
    for (const f of fs.readdirSync(path.join(root, 'data', 'armies', army)).filter(f => f.endsWith('.json') && f !== 'army.json'))
      assert.ok(UnitLabels.valid(json(`data/armies/${army}/${f}`).abbr), `${army}/${f}`);
});
