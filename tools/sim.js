#!/usr/bin/env node
/**
 * Run the simulator from the command line.
 *
 *   node tools/sim.js --a list-a.txt --b list-b.txt [--board games/<id>.json] [--n 1000]
 *                     [--first alternate|a|b|random] [--style-a balanced] [--style-b aggressive]
 *                     [--brain-a planner] [--brain-b simple]    styles: balanced, aggressive, objectives, cautious
 *   node tools/sim.js --game games/<id>.json [--n 1000]       armies and board from a played game
 *   add --replay <seed> --out sim.json                         save one game as a replay file
 *   add --primary-a <id> --primary-b <id>                      Chapter Approved primaries (data/missions/)
 *       [--fixed-a] [--fixed-b] [--no-battle-ready]            Fixed secondaries (default Tactical)
 *   add --simple                                               simple scoring instead (objectives and kill points)
 *
 * Lists are 40k app exports; stats come from data/armies/ (docs/datasheet-format.md).
 */
'use strict';
const fs = require('fs');
const ListGWApp = require('../js/list-gwapp.js');
const SimData = require('../js/sim/datasheets.js');
const SimEngine = require('../js/sim/engine.js');
const SimBatch = require('../js/sim/batch.js');
const { loadLibraryFs } = require('./lib/fs-library.js');

const args = {};
process.argv.slice(2).forEach((a, i, all) => {
  if (a.startsWith('--')) args[a.slice(2)] = all[i + 1] && !all[i + 1].startsWith('--') ? all[i + 1] : true;
});
if (!(args.game || (args.a && args.b))) {
  console.error(
    'Usage: node tools/sim.js --a list.txt --b list.txt [--board games/<id>.json] [--n 1000]  (or --game games/<id>.json)',
  );
  process.exit(2);
}

const lib = loadLibraryFs();
let lists,
  board,
  groups = {},
  colors = {};
if (args.game) {
  const g = JSON.parse(fs.readFileSync(args.game, 'utf8'));
  lists = { a: g.sides.a.list, b: g.sides.b.list };
  if (!lists.a || !lists.b) {
    console.error('That game has no army lists attached.');
    process.exit(1);
  }
  board = g.board;
  for (const s of ['a', 'b']) {
    colors[s] = g.sides[s].color;
    const linked = g.units.filter(u => u.side === s && Array.isArray(u.list)).map(u => u.list);
    if (linked.length) groups[s] = linked; // field units exactly as they were on the table
  }
} else {
  lists = {
    a: ListGWApp.parse(fs.readFileSync(args.a, 'utf8')),
    b: ListGWApp.parse(fs.readFileSync(args.b, 'utf8')),
  };
  board = args.board
    ? JSON.parse(fs.readFileSync(args.board, 'utf8')).board
    : require('../js/sim/mission.js').OPEN_BOARD;
}

const armies = {};
for (const s of ['a', 'b']) {
  const built = SimData.buildArmy(lib, lists[s], s, groups[s]);
  built.warnings.forEach(w => console.log(`! ${w}`));
  if (built.missing.length) {
    console.error(
      `${lists[s].faction}: no datasheet for ${built.missing.join(', ')}. Add them to data/armies/.`,
    );
    process.exit(1);
  }
  armies[s] = built.units;
}
const names = { a: lists.a.faction, b: lists.b.faction };
// Chapter Approved by default; ids are the primaries' ids in the deck file.
const deck = JSON.parse(fs.readFileSync(require('path').join(__dirname, '..', 'data', 'missions', 'chapter-approved-2026-27.json'), 'utf8'));
const mission = args.simple
  ? null
  : {
      deck,
      primary: { a: args['primary-a'] || deck.primaries[0].id, b: args['primary-b'] || deck.primaries[0].id },
      secondary: { a: args['fixed-a'] ? 'fixed' : 'tactical', b: args['fixed-b'] ? 'fixed' : 'tactical' },
      battleReady: !args['no-battle-ready'],
    };
for (const s of ['a', 'b'])
  if (mission && !deck.primaries.some(p => p.id === mission.primary[s])) {
    console.error(`No primary "${mission.primary[s]}". Ids: ${deck.primaries.map(p => p.id).join(', ')}`);
    process.exit(2);
  }
const opts = {
  board,
  armies,
  names,
  mission,
  style: { a: args['style-a'] || 'balanced', b: args['style-b'] || 'balanced' },
  brain: { a: args['brain-a'] || 'planner', b: args['brain-b'] || 'planner' },
};

if (args.replay) {
  const seed = +args.replay;
  const r = SimEngine.play({ ...opts, seed, first: args.first === 'b' ? 'b' : 'a', record: true });
  const game = SimEngine.toReplay(r, { board, lists, names, colors, style: opts.style, brain: opts.brain });
  fs.writeFileSync(args.out || `sim-${seed}.json`, JSON.stringify(game, null, 1) + '\n');
  console.log(
    `Seed ${seed}: ${names.a} ${r.vp[0]} – ${r.vp[1]} ${names.b}, saved to ${args.out || `sim-${seed}.json`}`,
  );
} else {
  const t0 = Date.now();
  const s = SimBatch.run({
    ...opts,
    n: +args.n || 1000,
    firstMode: args.first || 'alternate',
    seedStart: +args.seed || 1,
  });
  console.log(`${s.n} games in ${((Date.now() - t0) / 1000).toFixed(1)} s`);
  console.log(`${names.a} wins ${s.wins.a}% · ${names.b} wins ${s.wins.b}% · draws ${s.wins.draw}%`);
  console.log(
    `Average score ${s.avgVP[0]} – ${s.avgVP[1]} (primary ${s.avgPrimary.join('–')}, ${mission ? 'secondary' : 'kills'} ${s.avgSecondary.join('–')})`,
  );
  for (const f of ['a', 'b'])
    if (s.byFirst[f].n)
      console.log(
        `  ${names[f]} first (${s.byFirst[f].n}): ${names.a} ${s.byFirst[f].a}% · ${names.b} ${s.byFirst[f].b}%`,
      );
  console.log(
    `Watch: typical seed ${s.watch.typical}${s.watch.bestA ? `, best ${names.a} win ${s.watch.bestA}` : ''}${s.watch.bestB ? `, best ${names.b} win ${s.watch.bestB}` : ''}`,
  );
}
