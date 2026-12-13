#!/usr/bin/env node
/**
 * Check the dictionary (data/dictionary/) and refresh its index.
 *
 *   node tools/dictionary.js            check every file; exit 1 on errors
 *   node tools/dictionary.js --notes    also list entries marked "check"
 *   node tools/dictionary.js --index    rewrite index.json counts and dates from the faction files
 *   node tools/dictionary.js --find "Disgustingly Resilient" [--faction death-guard]
 */
'use strict';

const fs = require('fs');
const path = require('path');
const Dictionary = require('../js/dictionary.js');

const DATA = path.join(__dirname, '..', 'data');
const read = p => JSON.parse(fs.readFileSync(path.join(DATA, p), 'utf8'));
const args = process.argv.slice(2);
const flag = f => args.includes(f);
const opt = f => (args.includes(f) ? args[args.indexOf(f) + 1] : undefined);

const index = read('dictionary/index.json');
const factions = {};
for (const f of fs.readdirSync(path.join(DATA, 'dictionary/factions')).filter(n => n.endsWith('.json'))) {
  const j = read('dictionary/factions/' + f);
  factions[j.id] = j;
}

if (flag('--index')) {
  for (const f of index.factions) {
    const j = factions[f.id];
    delete f.file;
    delete f.detachments;
    delete f.checked;
    if (j) Object.assign(f, { file: `factions/${j.id}.json`, detachments: j.detachments.length, checked: j.source.checked });
  }
  fs.writeFileSync(path.join(DATA, 'dictionary/index.json'), JSON.stringify(index, null, 1) + '\n');
  console.log('index.json updated');
}

const parts = {
  index,
  core: read('dictionary/' + index.files.coreStratagems),
  glossary: read('dictionary/' + index.files.glossary),
  rules: read('rules.json'),
  factions,
};

if (opt('--find')) {
  const e = Dictionary.build(parts).find(opt('--find'), { faction: opt('--faction') });
  console.log(e ? `${e.kind}: ${e.name}${e.cp !== undefined ? ` (${e.cp}CP)` : ''} — ${e.text}` : 'not found');
  process.exit(e ? 0 : 1);
}

const { errors, notes } = Dictionary.check(parts);
const count = (f, k) => f.detachments.reduce((n, d) => n + d[k].length, 0);
console.log(`✓ core stratagems: ${parts.core.stratagems.length}, glossary terms: ${parts.glossary.terms.length}`);
for (const f of Object.values(factions))
  console.log(
    `✓ ${f.name}: ${f.detachments.length} detachments, ${count(f, 'enhancements')} enhancements, ${count(f, 'stratagems')} stratagems`,
  );
console.log(`  ${index.factions.filter(f => !f.file).length} factions still to write`);
if (flag('--notes')) notes.forEach(n => console.log('  note: ' + n));
else if (notes.length) console.log(`  ${notes.length} entries marked to check (--notes to list)`);
errors.forEach(e => console.log('✗ ' + e));
process.exit(errors.length ? 1 : 0);
