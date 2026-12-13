#!/usr/bin/env node
/**
 * Check the datasheet library (data/datasheets/) and rebuild its index.
 *
 *   node tools/datasheets.js           check every datasheet; exits 1 on errors
 *   node tools/datasheets.js --index   also rewrite data/datasheets/index.json from the folders
 *
 * Format: docs/datasheet-format.md. Rules text must be paraphrased (docs/content-rules.md).
 */
'use strict';
const fs = require('fs');
const path = require('path');
const SimRng = require('../js/sim/rng.js');
const SimData = require('../js/sim/datasheets.js');

const DIR = path.join(__dirname, '..', 'data', 'datasheets');
const STATS = ['M', 'T', 'Sv', 'W', 'Ld', 'OC'];
let failed = false;

/** Problems with one datasheet, as messages. */
function check(ds, file) {
  const errs = [];
  const need = (cond, msg) => {
    if (!cond) errs.push(msg);
  };
  need(ds.id && /^[a-z0-9-]+\/[a-z0-9-]+$/.test(ds.id), 'id should be "faction-slug/unit-slug"');
  need(ds.id && `${ds.id.split('/')[1]}.json` === file, `id doesn't match the file name ${file}`);
  need(ds.name, 'name missing');
  need(Array.isArray(ds.profiles) && ds.profiles.length, 'needs at least one profile');
  (ds.profiles || []).forEach((p, i) => {
    STATS.forEach(k => need(Number.isFinite(p[k]), `profiles[${i}].${k} should be a number`));
    if (p.inv !== undefined) need(p.inv >= 2 && p.inv <= 6, `profiles[${i}].inv should be 2–6`);
  });
  (ds.weapons || []).forEach((w, i) => {
    const p = `weapons[${i}] (${w.name || '?'})`;
    need(w.name, `${p}: name missing`);
    need(w.type === 'ranged' || w.type === 'melee', `${p}: type should be "ranged" or "melee"`);
    if (w.type === 'ranged') need(w.range > 0, `${p}: ranged weapons need a range`);
    for (const k of ['A', 'D']) {
      try {
        SimRng.parse(w[k]);
      } catch (e) {
        errs.push(`${p}: ${k} "${w[k]}" isn't a number or dice like D6+1`);
      }
    }
    need(w.skill >= 2 && w.skill <= 6, `${p}: skill (BS/WS) should be 2–6`);
    need(Number.isFinite(w.S), `${p}: S should be a number`);
    need(Number.isFinite(w.AP || 0) && (w.AP || 0) <= 0, `${p}: AP should be 0 or negative`);
    const other = SimData.weaponFlags(w.keywords).other;
    if (other.length) console.log(`   note    ${p}: keywords the simulator ignores: ${other.join(', ')}`);
  });
  (ds.abilities || []).forEach((a, i) =>
    need(a.name && a.summary, `abilities[${i}]: needs a name and a summary in your own words`),
  );
  return errs;
}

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
  const fac = fs.existsSync(facFile) ? JSON.parse(fs.readFileSync(facFile, 'utf8')) : null;
  if (!fac) {
    console.log(`✗ ${slug}: missing _faction.json`);
    failed = true;
    continue;
  }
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
    const errs = check(JSON.parse(fs.readFileSync(path.join(DIR, slug, f), 'utf8')), f);
    console.log(`${errs.length ? '✗' : '✓'} ${slug}/${f}`);
    errs.forEach(e => console.log(`   error   ${e}`));
    if (errs.length) failed = true;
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
