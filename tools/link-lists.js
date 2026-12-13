#!/usr/bin/env node
/**
 * Link a game's units to its army lists (units[].list), using js/list-link.js.
 *
 *   node tools/link-lists.js games/<id>.json          show the suggested links
 *   node tools/link-lists.js games/<id>.json --write  save them into the game file
 *
 * Existing links are kept unless --replace is given.
 */
'use strict';
const fs = require('fs');
const F = require('../js/format.js');
const L = require('../js/list-link.js');

const [file, ...flags] = process.argv.slice(2);
if (!file) {
  console.error('Usage: node tools/link-lists.js games/<id>.json [--write] [--replace]');
  process.exit(2);
}
const game = F.migrate(JSON.parse(fs.readFileSync(file, 'utf8')));
const replace = flags.includes('--replace');
let changed = 0;

for (const side of F.SIDES) {
  const list = game.sides[side].list;
  console.log(
    `\n${game.sides[side].faction} (${side})${list ? `: ${list.name}` : ': no army list attached'}`,
  );
  if (!list) continue;
  const { links, unmatched, unused } = L.suggest(game, side);
  for (const u of game.units.filter(x => x.side === side)) {
    const has = Array.isArray(u.list);
    const s = links[u.id];
    const label = ix => ix.map(i => `${i}:${list.units[i].name}`).join(' + ');
    if (has && !replace) console.log(`  ${u.id.padEnd(5)} keeps   ${label(u.list)}`);
    else if (s) {
      console.log(`  ${u.id.padEnd(5)} →       ${label(s)}`);
      u.list = s;
      changed++;
    } else console.log(`  ${u.id.padEnd(5)} ?       no unambiguous match for "${u.name}" (${u.pts} pts)`);
  }
  if (unmatched.length) console.log(`  Not matched: ${unmatched.join(', ')}`);
  if (unused.length)
    console.log(`  List entries not on the table: ${unused.map(i => list.units[i].name).join(', ')}`);
}

if (flags.includes('--write') && changed) {
  fs.writeFileSync(file, JSON.stringify(game, null, 1) + '\n');
  console.log(`\nSaved ${changed} link(s) to ${file}`);
} else if (changed) {
  console.log('\nRun again with --write to save.');
}
