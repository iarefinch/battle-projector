#!/usr/bin/env node
/**
 * Write a changes bundle exported from the Rules or Armies page into the repo.
 *
 *   node tools/apply-changes.js battle-projector-changes-2026-12-13.json
 *
 * Only data/rules/rules.json and files in data/armies/<army>/ are accepted. Afterwards the datasheet
 * index is rebuilt and everything is checked (tools/armies.js).
 */
'use strict';
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const file = process.argv[2];
if (!file) {
  console.error('Usage: node tools/apply-changes.js <changes.json>');
  process.exit(2);
}
const bundle = JSON.parse(fs.readFileSync(file, 'utf8'));
if (bundle.format !== 'battle-projector-changes') {
  console.error('That is not a Battle Projector changes file.');
  process.exit(1);
}

const allowed = p => p === 'data/rules/rules.json' || /^data\/armies\/[a-z0-9-]+\/(lists\/)?[a-z0-9_-]+\.json$/.test(p);
for (const p of [...Object.keys(bundle.files || {}), ...(bundle.deleted || [])]) {
  if (!allowed(p)) {
    console.error(`Refusing ${p}: only data/rules/rules.json and data/armies/ can be changed this way.`);
    process.exit(1);
  }
}
for (const [p, json] of Object.entries(bundle.files || {})) {
  const full = path.join(ROOT, p);
  fs.mkdirSync(path.dirname(full), { recursive: true });
  fs.writeFileSync(full, JSON.stringify(json, null, 1) + '\n');
  console.log(`wrote   ${p}`);
}
for (const p of bundle.deleted || []) {
  const full = path.join(ROOT, p);
  if (fs.existsSync(full)) {
    fs.unlinkSync(full);
    console.log(`deleted ${p}`);
  }
}
execFileSync(process.execPath, [path.join(__dirname, 'armies.js'), '--index'], { stdio: 'inherit' });
