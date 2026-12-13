#!/usr/bin/env node
/**
 * Check the rules catalogue (data/rules.json) and the datasheet library (data/datasheets/),
 * and rebuild the library's index.
 *
 *   node tools/datasheets.js           check everything; exits 1 on errors
 *   node tools/datasheets.js --notes   also list notes (rules not in the catalogue or not simulated)
 *   node tools/datasheets.js --index   also rewrite data/datasheets/index.json from the folders
 *
 * The checks themselves live in js/datasheet-check.js, shared with the Rules and Units pages.
 * Formats: docs/datasheet-format.md. Rules text must be paraphrased (docs/content-rules.md).
 */
'use strict';
const fs = require('fs');
const path = require('path');
const Check = require('../js/datasheet-check.js');

const DATA = path.join(__dirname, '..', 'data');
const DIR = path.join(DATA, 'datasheets');
const VERBOSE = process.argv.includes('--notes');
let failed = false;

/** Print one file's result. */
function report(label, { errors, notes }) {
  const hint =
    notes.length && !VERBOSE ? `  (${notes.length} note${notes.length > 1 ? 's' : ''}; --notes to show)` : '';
  console.log(`${errors.length ? '✗' : '✓'} ${label}${hint}`);
  errors.forEach(e => console.log(`   error   ${e}`));
  if (VERBOSE) notes.forEach(n => console.log(`   note    ${n}`));
  if (errors.length) failed = true;
}

const catalogue = JSON.parse(fs.readFileSync(path.join(DATA, 'rules.json'), 'utf8'));
report('rules.json', Check.catalogue(catalogue));

const index = {
  about:
    "Datasheet library. One folder per faction; list every unit file here (static hosting can't list folders). Rebuild with: node tools/datasheets.js --index",
  factions: {},
};
for (const slug of fs
  .readdirSync(DIR)
  .filter(d => fs.statSync(path.join(DIR, d)).isDirectory())
  .sort()) {
  const facFile = path.join(DIR, slug, '_faction.json');
  if (!fs.existsSync(facFile)) {
    console.log(`✗ ${slug}: missing _faction.json`);
    failed = true;
    continue;
  }
  const fac = JSON.parse(fs.readFileSync(facFile, 'utf8'));
  const fc = Check.faction(fac);
  if (fac.id !== slug) fc.errors.push(`id "${fac.id}" doesn't match the folder ${slug}`);
  report(`${slug}/_faction.json`, fc);
  const files = fs
    .readdirSync(path.join(DIR, slug))
    .filter(f => f.endsWith('.json') && !f.startsWith('_'))
    .sort();
  index.factions[slug] = {
    name: fac.name,
    aliases: fac.aliases || [],
    ...(fac.fictional ? { fictional: true } : {}),
    units: files,
  };
  for (const f of files) {
    const ds = JSON.parse(fs.readFileSync(path.join(DIR, slug, f), 'utf8'));
    const res = Check.datasheet(ds, catalogue);
    const want = `${slug}/${f.replace(/\.json$/, '')}`;
    if (ds.id !== want) res.errors.push(`id "${ds.id}" should be "${want}" (folder/file name)`);
    report(`${slug}/${f}`, res);
  }
}

const current = JSON.parse(fs.readFileSync(path.join(DIR, 'index.json'), 'utf8'));
if (process.argv.includes('--index')) {
  fs.writeFileSync(path.join(DIR, 'index.json'), JSON.stringify(index, null, 1) + '\n');
  console.log('index.json rebuilt');
} else if (JSON.stringify(current.factions) !== JSON.stringify(index.factions)) {
  console.log('✗ index.json is out of date: run node tools/datasheets.js --index');
  failed = true;
}
process.exit(failed ? 1 : 0);
