#!/usr/bin/env node
/**
 * Give a game's units the labels their datasheets set (js/unit-labels.js), so replays and simulations
 * of the same armies show the same tags.
 *
 *   node tools/labels.js games/*.json            show what would change
 *   node tools/labels.js --write games/*.json    change the files
 *
 * A unit is matched to its datasheets through its army list entries (`list` indexes), or else by the
 * parts of its name ("Typhus + Poxwalkers"). Units with no datasheet keep their label. Repeats get -A, -B.
 * The abbreviations are also copied into the game's snapshot datasheets (they're presentation, not rules).
 */
'use strict';
const fs = require('fs');
const path = require('path');
const UnitLabels = require('../js/unit-labels.js');
const ListCheck = require('../js/list-check.js');
const M = require('../js/datasheet-model.js');

const DIR = path.join(__dirname, '..', 'data', 'armies');
const read = p => JSON.parse(fs.readFileSync(p, 'utf8'));
const args = process.argv.slice(2);
const write = args.includes('--write');
const files = args.filter(a => !a.startsWith('--'));
if (!files.length) {
  console.log('Usage: node tools/labels.js [--write] games/<file>.json …');
  process.exit(1);
}

const armies = fs
  .readdirSync(DIR)
  .filter(d => fs.existsSync(path.join(DIR, d, 'army.json')))
  .map(d => ({
    name: read(path.join(DIR, d, 'army.json')).name,
    sheets: fs
      .readdirSync(path.join(DIR, d))
      .filter(f => f.endsWith('.json') && f !== 'army.json')
      .map(f => read(path.join(DIR, d, f))),
  }));
/** A datasheet for a list entry or a name part: exact, else after dropping counts and brackets, else by prefix. */
function find(name, sheets) {
  const clean = String(name)
    .replace(/^\d+\s*x?\s+/i, '')
    .replace(/\s*\(.*?\)\s*/g, ' ')
    .trim();
  return (
    ListCheck.findDatasheet(name, sheets) ||
    ListCheck.findDatasheet(clean, sheets) ||
    sheets.find(d => M.key(d.name).startsWith(M.key(clean))) ||
    null
  );
}
const sheetsFor = faction => (armies.find(a => M.same(a.name, faction)) || { sheets: [] }).sheets;

for (const f of files) {
  const g = read(f);
  if (!g.units || !g.sides) continue;
  const bases = g.units.map(u => {
    const side = g.sides[u.side] || {};
    const sheets = sheetsFor((side.list && side.list.faction) || side.faction);
    const names = Array.isArray(u.list) && side.list ? u.list.map(i => (side.list.units[i] || {}).name) : String(u.name).split(/\s*\+\s*/);
    const entries = names.map(n => ({ name: n, ds: find(n, sheets) }));
    const known = entries.filter(e => e.ds);
    if (!known.length) return null; // no datasheet: keep the label it has
    // A leader without a datasheet yet counts as a character that isn't an Epic Hero.
    return UnitLabels.base(entries.map(e => e.ds ? e : { name: e.name, ds: { name: e.name, keywords: ['Character'] } }));
  });
  // Units without datasheets keep their label's own base (INF-A → INF) so repeats are lettered alike.
  const full = bases.map((b, i) => b || String(g.units[i].label).replace(/-[A-Za-z]$/, '').toUpperCase());
  const labels = UnitLabels.assign(full);
  const changes = g.units.map((u, i) => (u.label !== labels[i] ? `${u.label} → ${labels[i]}` : null)).filter(Boolean);
  g.units.forEach((u, i) => (u.label = labels[i]));
  // Abbreviations into the snapshot datasheets.
  for (const s of ['a', 'b']) {
    const snap = g.sides[s] && g.sides[s].snapshot;
    if (!snap) continue;
    const sheets = sheetsFor(g.sides[s].list ? g.sides[s].list.faction : g.sides[s].faction);
    for (const d of snap.datasheets || []) {
      const now = sheets.find(x => M.same(x.name, d.name));
      if (now && now.abbr && d.abbr !== now.abbr) {
        d.abbr = now.abbr;
        changes.push(`snapshot ${d.name}: ${now.abbr}`);
      }
    }
  }
  if (write && changes.length) fs.writeFileSync(f, JSON.stringify(g, null, 1) + '\n');
  console.log(`${changes.length ? (write ? '✓' : '~') : '·'} ${f}${changes.length ? `: ${changes.join(', ')}` : ''}`);
}
