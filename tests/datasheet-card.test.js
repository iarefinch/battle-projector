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

test('card: dice rolls become a table and key numbers stand out', () => {
  const html = Card.html(DG('typhus'), { catalogue });
  assert.match(html, /<table class="ds-roll">/);
  assert.match(html, /<td>2–5<\/td><td>The target suffers <b>D6<\/b> <b>mortal wounds<\/b>/);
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
