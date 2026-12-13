/**
 * Node helper: load the datasheet library from data/datasheets/ on disk and the rules catalogue (the browser uses js/library.js).
 */
'use strict';
const fs = require('fs');
const path = require('path');
const SimData = require('../../js/sim/datasheets.js');

function loadLibraryFs(dir = path.join(__dirname, '..', '..', 'data', 'datasheets')) {
  const index = JSON.parse(fs.readFileSync(path.join(dir, 'index.json'), 'utf8'));
  const files = {};
  for (const [slug, fac] of Object.entries(index.factions || {})) {
    for (const f of fac.units || [])
      files[`${slug}/${f}`] = JSON.parse(fs.readFileSync(path.join(dir, slug, f), 'utf8'));
  }
  const rules = JSON.parse(fs.readFileSync(path.join(dir, '..', 'rules.json'), 'utf8'));
  return SimData.makeLibrary(index, files, rules);
}

module.exports = { loadLibraryFs };
