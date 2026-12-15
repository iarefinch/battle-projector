#!/usr/bin/env node
/**
 * Save the rules as they are today with a game: a copy of the datasheets, army rules, detachment and
 * rule summaries each side's army list uses, in `sides.<side>.snapshot` (docs/game-format.md).
 * Replays then keep showing what was true when the game was played, after GW changes points or rules.
 *
 *   node tools/snapshot.js games/2026-12-07-x.json …   snapshot sides that don't have one yet
 *   node tools/snapshot.js --force games/….json       replace existing snapshots (only to fix a mistake)
 *
 * Run it when a game is added, while the datasheets still match the day it was played.
 * A side whose army has no datasheets yet is skipped; run the tool again once they're typed in.
 */
'use strict';
const fs = require('fs');
const path = require('path');
const GameSnapshot = require('../js/game-snapshot.js');
const M = require('../js/datasheet-model.js');

const ROOT = path.join(__dirname, '..');
const DIR = path.join(ROOT, 'data', 'armies');
const read = p => JSON.parse(fs.readFileSync(p, 'utf8'));
const args = process.argv.slice(2);
const force = args.includes('--force');
const files = args.filter(a => !a.startsWith('--'));

if (!files.length) {
  console.log('Usage: node tools/snapshot.js [--force] games/<file>.json …');
  process.exit(1);
}

// The current library: each army folder's army.json and datasheets, found by army name.
const armies = fs
  .readdirSync(DIR)
  .filter(d => fs.existsSync(path.join(DIR, d, 'army.json')))
  .map(d => ({
    army: read(path.join(DIR, d, 'army.json')),
    datasheets: fs
      .readdirSync(path.join(DIR, d))
      .filter(f => f.endsWith('.json') && f !== 'army.json')
      .map(f => read(path.join(DIR, d, f))),
  }));
const find = faction => armies.find(a => M.same(a.army.name, faction)) || null;
const catalogue = read(path.join(ROOT, 'data', 'rules', 'rules.json'));

for (const f of files) {
  const game = read(f);
  if (!game.sides) {
    console.log(`· ${f}: not a game`);
    continue;
  }
  const done = GameSnapshot.add(game, {
    datasheetsFor: x => (find(x) || {}).datasheets,
    armyFor: x => (find(x) || {}).army,
    catalogue,
    date: new Date().toISOString().slice(0, 10), // when it was taken
    force,
  });
  if (done.length) fs.writeFileSync(f, JSON.stringify(game, null, 1) + '\n');
  const sides = ['a', 'b'].map(s => {
    const side = game.sides[s] || {};
    const what = !side.list ? 'no army list' : side.snapshot ? `${side.snapshot.datasheets.length} datasheets` : 'no datasheets yet';
    return `${side.faction || s}: ${what}${done.includes(s) ? ' (saved now)' : ''}`;
  });
  console.log(`${done.length ? '✓' : '·'} ${f}: ${sides.join('; ')}`);
}
