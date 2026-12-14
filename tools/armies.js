#!/usr/bin/env node
/**
 * Check every army in data/armies/ and rebuild its index.
 * Each army folder holds army.json (army rules, detachments, enhancements, stratagems) and one file per
 * unit datasheet, plus saved army lists in lists/. The index lists every army, including those with
 * no folder yet.
 *
 *   node tools/armies.js           check everything; exits 1 on errors
 *   node tools/armies.js --notes   also list notes (entries marked "check", rules the simulator skips)
 *   node tools/armies.js --index   also rewrite data/armies/index.json from the folders
 *
 * Checks live in js/datasheet-check.js (datasheets) and js/dictionary.js (army rules), shared with
 * the Armies page. Formats: docs/datasheet-format.md, docs/rules-data.md. Rules text is always
 * reworded (docs/content-rules.md).
 */
'use strict';
const fs = require('fs');
const path = require('path');
const Check = require('../js/datasheet-check.js');
const Dictionary = require('../js/dictionary.js');
const ListCheck = require('../js/list-check.js');

const DATA = path.join(__dirname, '..', 'data');
const DIR = path.join(DATA, 'armies');
const VERBOSE = process.argv.includes('--notes');
let failed = false;
const read = p => JSON.parse(fs.readFileSync(p, 'utf8'));

/** Print one file's result. */
function report(label, { errors, notes }) {
  const hint =
    notes.length && !VERBOSE ? `  (${notes.length} note${notes.length > 1 ? 's' : ''}; --notes to show)` : '';
  console.log(`${errors.length ? '✗' : '✓'} ${label}${hint}`);
  errors.forEach(e => console.log(`   error   ${e}`));
  if (VERBOSE) notes.forEach(n => console.log(`   note    ${n}`));
  if (errors.length) failed = true;
}

const catalogue = read(path.join(DATA, 'rules', 'rules.json'));
const current = read(path.join(DIR, 'index.json'));
const index = { about: current.about, factions: {} };

// Armies listed in the index but without a folder stay listed (still to write).
const folders = fs.readdirSync(DIR).filter(d => fs.statSync(path.join(DIR, d)).isDirectory());
const ids = [...new Set([...Object.keys(current.factions), ...folders])].sort();
for (const slug of ids) {
  const was = current.factions[slug] || {};
  const armyFile = path.join(DIR, slug, 'army.json');
  const has = fs.existsSync(armyFile);
  const army = has ? read(armyFile) : null;
  if (army) {
    const basic = Check.faction(army);
    const rules = Dictionary.checkArmy(army);
    if (army.id !== slug) basic.errors.push(`id "${army.id}" doesn't match the folder ${slug}`);
    report(`${slug}/army.json`, { errors: [...basic.errors, ...rules.errors], notes: rules.notes });
  } else if (folders.includes(slug)) {
    console.log(`✗ ${slug}: folder without army.json`);
    failed = true;
  }
  const units = folders.includes(slug)
    ? fs
        .readdirSync(path.join(DIR, slug))
        .filter(f => f.endsWith('.json') && f !== 'army.json')
        .sort()
    : [];
  for (const f of units) {
    const ds = read(path.join(DIR, slug, f));
    const res = Check.datasheet(ds, catalogue);
    const want = `${slug}/${f.replace(/\.json$/, '')}`;
    if (ds.id !== want) res.errors.push(`id "${ds.id}" should be "${want}" (folder/file name)`);
    report(`${slug}/${f}`, res);
  }
  // Saved army lists: they must read, and their checks against the datasheets show as notes.
  const listDir = path.join(DIR, slug, 'lists');
  const lists = fs.existsSync(listDir)
    ? fs
        .readdirSync(listDir)
        .filter(f => f.endsWith('.json'))
        .sort()
    : [];
  const sheets = units.map(f => read(path.join(DIR, slug, f)));
  for (const f of lists) {
    const list = read(path.join(listDir, f));
    const errors = [];
    if (list.id !== f.replace(/\.json$/, '')) errors.push(`id "${list.id}" should match the file name`);
    if (!Array.isArray(list.units)) errors.push('units missing');
    const r = errors.length ? { issues: [], units: [] } : ListCheck.check(list, { army, datasheets: sheets });
    const notes = [...r.issues, ...r.units.flatMap(u => u.issues.map(i => `${u.unit.name}: ${i}`))];
    report(`${slug}/lists/${f}`, { errors, notes });
  }
  const name = (army && army.name) || was.name || slug;
  index.factions[slug] = {
    name,
    group: (army && army.group) || was.group || '',
    aliases: (army && army.aliases) || was.aliases || [],
    ...((army && army.fictional) || was.fictional ? { fictional: true } : {}),
    army: has,
    units,
    ...(lists.length ? { lists } : {}),
    ...(army && !army.fictional
      ? { detachments: (army.detachments || []).length, checked: army.source && army.source.checked }
      : {}),
  };
}

const todo = Object.values(index.factions).filter(f => !f.army).length;
console.log(`  ${todo} armies still to write`);
if (process.argv.includes('--index')) {
  fs.writeFileSync(path.join(DIR, 'index.json'), JSON.stringify(index, null, 1) + '\n');
  console.log('index.json rebuilt');
} else if (JSON.stringify(current.factions) !== JSON.stringify(index.factions)) {
  console.log('✗ index.json is out of date: run node tools/armies.js --index');
  failed = true;
}
process.exit(failed ? 1 : 0);
