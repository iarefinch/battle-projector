/**
 * Node helper: load the armies' unit datasheets from data/armies/ on disk and the weapon and unit rules
 * catalogue from data/rules/rules.json (the browser uses js/library.js).
 */
'use strict';
const fs = require('fs');
const path = require('path');
const SimData = require('../../js/sim/datasheets.js');

const DATA = path.join(__dirname, '..', '..', 'data');

function loadLibraryFs(dir = path.join(DATA, 'armies')) {
  const index = JSON.parse(fs.readFileSync(path.join(dir, 'index.json'), 'utf8'));
  const files = {};
  for (const [slug, fac] of Object.entries(index.factions || {})) {
    for (const f of fac.units || [])
      files[`${slug}/${f}`] = JSON.parse(fs.readFileSync(path.join(dir, slug, f), 'utf8'));
    const army = path.join(dir, slug, 'army.json');
    if (fs.existsSync(army)) files[`${slug}/army.json`] = JSON.parse(fs.readFileSync(army, 'utf8'));
  }
  const rules = JSON.parse(fs.readFileSync(path.join(DATA, 'rules', 'rules.json'), 'utf8'));
  return SimData.makeLibrary(index, files, rules);
}

module.exports = { loadLibraryFs };
