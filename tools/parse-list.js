#!/usr/bin/env node
/**
 * Turn a list export (40k app or New Recruit) into army-list JSON (docs/army-list-format.md).
 *
 *   node tools/parse-list.js list.txt            JSON for every list in the file
 *   node tools/parse-list.js list.txt --summary  one line per unit instead
 *   pbpaste | node tools/parse-list.js -         read from standard input
 */
'use strict';
const fs = require('fs');
const path = require('path');
const ListReader = require('../js/import/list-reader.js');
const P = require('../js/list-gwapp.js');

// Every written-up army, so enhancements and detachments are recognised.
const DIR = path.join(__dirname, '..', 'data', 'armies');
const armies = fs
  .readdirSync(DIR)
  .map(d => path.join(DIR, d, 'army.json'))
  .filter(f => fs.existsSync(f))
  .map(f => JSON.parse(fs.readFileSync(f, 'utf8')));

const [file, ...flags] = process.argv.slice(2);
if (!file) {
  console.error('Usage: node tools/parse-list.js <file | -> [--summary]');
  process.exit(2);
}
const text = fs.readFileSync(file === '-' ? 0 : file, 'utf8');
let lists;
try {
  lists = ListReader.lists(text, { armies });
} catch (e) {
  console.error(e.message);
  process.exit(1);
}

if (flags.includes('--summary')) {
  for (const l of lists) {
    console.log(`${l.name} — ${l.faction}, ${l.detachments.map(d => d.name).join(' / ')}, ${l.points} pts`);
    for (const f of P.fielded(l)) console.log(`  ${String(f.points).padStart(4)}  ${f.name}`);
    l.warnings.forEach(w => console.log(`  ! ${w}`));
  }
} else {
  console.log(JSON.stringify(lists.length === 1 ? lists[0] : lists, null, 1));
}
