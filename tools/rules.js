#!/usr/bin/env node
/**
 * Check the game-wide rules in data/rules/: weapon and unit rules (rules.json), core stratagems and
 * terms. Armies are checked by tools/armies.js.
 *
 *   node tools/rules.js            check; exit 1 on errors
 *   node tools/rules.js --notes    also list entries marked "check"
 *   node tools/rules.js --find "Disgustingly Resilient" [--faction death-guard]   look anything up,
 *                                  armies included
 */
'use strict';

const fs = require('fs');
const path = require('path');
const Dictionary = require('../js/dictionary.js');
const Check = require('../js/datasheet-check.js');

const DATA = path.join(__dirname, '..', 'data');
const getJson = async p => JSON.parse(fs.readFileSync(path.join(DATA, p.replace(/^data\//, '')), 'utf8'));
const args = process.argv.slice(2);
const opt = f => (args.includes(f) ? args[args.indexOf(f) + 1] : undefined);

(async () => {
  const book = await Dictionary.load(getJson);
  const P = book.parts;
  if (opt('--find')) {
    const e = book.find(opt('--find'), { faction: opt('--faction') });
    console.log(e ? `${e.kind}: ${e.name}${e.cp !== undefined ? ` (${e.cp}CP)` : ''} — ${e.text}` : 'not found');
    process.exit(e ? 0 : 1);
  }
  const cat = Check.catalogue(P.rules);
  const game = Dictionary.checkGame(P);
  const errors = [...cat.errors, ...game.errors];
  console.log(
    `${errors.length ? '✗' : '✓'} rules: ${P.rules.rules.length} weapon and unit rules, ${P.core.stratagems.length} core stratagems, ${P.glossary.terms.length} terms`,
  );
  if (args.includes('--notes')) game.notes.forEach(n => console.log('  note: ' + n));
  errors.forEach(e => console.log('✗ ' + e));
  process.exit(errors.length ? 1 : 0);
})();
