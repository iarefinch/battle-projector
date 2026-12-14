#!/usr/bin/env node
/**
 * Check every game in games/ against the format, and the library index against the files.
 *
 *   node tools/validate.js           check only; exits 1 if anything is wrong
 *   node tools/validate.js --migrate also upgrade older game files to the current version in place
 *   node tools/validate.js --index   rebuild games/index.json (the replays library) from the game files
 *
 * No dependencies: uses the same js/format.js as the viewer.
 */
'use strict';
const fs = require('fs');
const path = require('path');
const F = require('../js/format.js');

const ROOT = path.join(__dirname, '..');
const GAMES = path.join(ROOT, 'games');
const MIGRATE = process.argv.includes('--migrate');
const rel = p => path.relative(ROOT, p);
let failed = false;

const WRITE_INDEX = process.argv.includes('--index');
const index = JSON.parse(fs.readFileSync(path.join(GAMES, 'index.json'), 'utf8'));
const listed = new Map((index.games || []).map(e => [e.file, e]));
const fresh = []; // games/index.json as it should be: one summary per game (BattleFormat.summary)

for (const name of fs
  .readdirSync(GAMES)
  .filter(n => n.endsWith('.json') && n !== 'index.json')
  .sort()) {
  const file = path.join(GAMES, name);
  const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
  const before = raw.version;
  let game;
  try {
    game = F.migrate(raw);
  } catch (e) {
    console.log(`✗ ${rel(file)}: ${e.message}`);
    failed = true;
    continue;
  }

  const { errors, warnings } = F.validate(game);

  // Library checks: the file name, the index entry and the photo paths.
  if (`${game.meta.id}.json` !== name) errors.push(`meta.id: "${game.meta.id}" doesn't match the file name`);
  fresh.push(F.summary(game, `games/${name}`));
  listed.delete(`games/${name}`);
  game.frames.forEach((f, i) => {
    if (f.image && !/^(https?:|data:)/.test(f.image) && !fs.existsSync(path.join(ROOT, f.image)))
      errors.push(`frames[${i}].image: ${f.image} not found`);
  });

  if (MIGRATE && before !== game.version && !errors.length) {
    fs.writeFileSync(file, JSON.stringify(game, null, 1) + '\n');
    console.log(`↑ ${rel(file)}: upgraded v${before || 1} → v${game.version}`);
  } else if (before !== F.VERSION) {
    errors.push(`version ${before || 1}; run with --migrate to upgrade`);
  }

  console.log(
    `${errors.length ? '✗' : '✓'} ${rel(file)} (${game.frames.length} frames, ${game.units.length} units)`,
  );
  errors.forEach(m => console.log(`   error   ${m}`));
  warnings.forEach(m => console.log(`   warning ${m}`));
  if (errors.length) failed = true;
}

// The index is generated from the games, newest first: never edited by hand.
fresh.sort((a, b) => String(b.date).localeCompare(String(a.date)) || a.id.localeCompare(b.id));
const next = { about: 'Replays library: one summary per game, newest first. Generated: node tools/validate.js --index', games: fresh };
if (WRITE_INDEX) {
  fs.writeFileSync(path.join(GAMES, 'index.json'), JSON.stringify(next, null, 1) + '\n');
  console.log(`games/index.json rebuilt (${fresh.length} games)`);
} else if (JSON.stringify(index.games) !== JSON.stringify(fresh)) {
  for (const file of listed.keys()) console.log(`✗ games/index.json lists ${file}, which doesn't exist`);
  console.log('✗ games/index.json is out of date: run node tools/validate.js --index');
  failed = true;
}
process.exit(failed ? 1 : 0);
