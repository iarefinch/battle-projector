#!/usr/bin/env node
/**
 * Measure one AI against another, so a change to the planner is kept only if it plays better.
 *
 *   node tools/ai-ladder.js [--n 40] [--new planner] [--old simple] [--new-style balanced] [--old-style balanced]
 *                           [--weights '{"danger":1}']   changed weights for the new AI's style
 *
 * Every matchup is played both ways round: the new AI with army A against the old one with B, then swapped. Armies and
 * boards aren't equally strong, but both AIs get each of them, so what's left is how well they play. 50% means
 * equally good. `--n` is the number of games per matchup and way round; primaries rotate through the deck.
 *
 * Matchups: the armies of every played game whose units all have datasheets, against each other and against
 * themselves, on every played board and the open one; and the fictional test armies on the open board.
 * Work is split over the machine's cores.
 */
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { Worker, isMainThread, parentPort, workerData } = require('worker_threads');
const ListGWApp = require('../js/list-gwapp.js');
const SimData = require('../js/sim/datasheets.js');
const SimEngine = require('../js/sim/engine.js');
const SimMission = require('../js/sim/mission.js');
const SimPlanner = require('../js/sim/planner.js');
const { loadLibraryFs } = require('./lib/fs-library.js');

const ROOT = path.join(__dirname, '..');
const json = f => JSON.parse(fs.readFileSync(path.join(ROOT, f), 'utf8'));

/** The matchups: { name, board, armies: { a, b } }. */
function matchups() {
  const lib = loadLibraryFs();
  const boards = [{ name: 'open', board: SimMission.OPEN_BOARD }];
  const armies = []; // { name, build(side) }
  for (const f of fs.readdirSync(path.join(ROOT, 'games')).filter(x => x.endsWith('.json'))) {
    const g = json(`games/${f}`);
    if (!g.board || !g.sides) continue;
    if (g.board.zones && (g.board.objectives || []).length)
      boards.push({ name: f.slice(0, 10), board: g.board });
    for (const s of ['a', 'b']) {
      const { list, faction } = g.sides[s];
      if (!list || armies.some(x => x.name === faction)) continue;
      const build = side =>
        SimData.buildArmy(
          lib,
          list,
          side,
          g.units.filter(u => u.side === s && u.list).map(u => u.list),
        );
      const t = build('a');
      if (!t.missing.length && t.units.length)
        armies.push({ name: faction, build: side => build(side).units });
    }
  }
  const out = [];
  for (const { name, board } of boards)
    armies.forEach((x, i) =>
      armies
        .slice(i)
        .forEach(y =>
          out.push({
            name: `${x.name} vs ${y.name} (${name})`,
            board,
            armies: { a: x.build('a'), b: y.build('b') },
          }),
        ),
    );
  const sample = (f, s) =>
    SimData.buildArmy(lib, ListGWApp.parse(fs.readFileSync(path.join(ROOT, 'data/samples', f), 'utf8')), s)
      .units;
  out.push({
    name: 'test-legion vs test-horde (open)',
    board: SimMission.OPEN_BOARD,
    armies: { a: sample('test-legion.txt', 'a'), b: sample('test-horde.txt', 'b') },
  });
  return out;
}

/** Play game `i` of a matchup with the new AI on side `s`: its result (1, 0.5 or 0) and VP margin. */
function playOne(m, s, i, deck, NEW, OLD) {
  const o = s === 'a' ? 'b' : 'a';
  const id = k => deck.primaries[k % deck.primaries.length].id;
  const r = SimEngine.play({
    board: m.board,
    armies: m.armies,
    mission: { deck, primary: { a: id(i), b: id(i * 7 + 1) }, secondary: {} },
    brain: { [s]: NEW.brain, [o]: OLD.brain },
    style: { [s]: NEW.style, [o]: OLD.style },
    first: i % 2 ? 'a' : 'b',
    seed: 1000 + i,
  });
  return [r.winner === s ? 1 : r.winner === 'draw' ? 0.5 : 0, (s === 'a' ? 1 : -1) * (r.vp[0] - r.vp[1])];
}

function main() {
  const args = {};
  process.argv.slice(2).forEach((a, i, all) => a.startsWith('--') && (args[a.slice(2)] = all[i + 1]));
  const job = {
    n: +args.n || 40,
    NEW: { brain: args.new || 'planner', style: args.weights ? 'trial' : args['new-style'] || 'balanced' },
    OLD: { brain: args.old || 'simple', style: args['old-style'] || 'balanced' },
    trial: args.weights
      ? { ...SimPlanner.STYLES[args['new-style'] || 'balanced'], ...JSON.parse(args.weights) }
      : null,
  };
  const names = matchups().map(m => m.name);
  const sum = names.map(() => ({ a: 0, b: 0, vp: 0 }));
  const cores = Math.max(1, os.cpus().length);
  const t0 = Date.now();
  let running = cores;
  for (let part = 0; part < cores; part++) {
    const w = new Worker(__filename, { workerData: { ...job, part, cores } });
    w.on('message', ({ k, s, win, vp }) => ((sum[k][s] += win), (sum[k].vp += vp)));
    w.on('error', e => (console.error(e), process.exit(1)));
    w.on('exit', () => {
      if (--running) return;
      const { n, NEW, OLD } = job;
      const pct = x => `${((100 * x) / n).toFixed(0)}%`.padStart(4);
      if (!args.brief)
        names.forEach((name, k) =>
          console.log(
            `${((50 * (sum[k].a + sum[k].b)) / n).toFixed(1).padStart(5)}%  ${name}: with the first army ${pct(sum[k].a)}, the second ${pct(sum[k].b)}, ${(sum[k].vp / (2 * n)).toFixed(1)} VP ahead`,
          ),
        );
      const games = 2 * n * names.length,
        p = sum.reduce((t, x) => t + x.a + x.b, 0) / games;
      console.log(
        `${(100 * p).toFixed(1)}% ± ${((196 * Math.sqrt(p * (1 - p))) / Math.sqrt(games)).toFixed(1)}  ${NEW.brain} (${args.weights || NEW.style}) against ${OLD.brain} (${OLD.style}), ${games} games, ${((Date.now() - t0) / 1000).toFixed(0)} s`,
      );
    });
  }
}

function work() {
  const { n, NEW, OLD, trial, part, cores } = workerData;
  if (trial) SimPlanner.STYLES.trial = trial;
  const deck = json('data/missions/chapter-approved-2026-27.json');
  matchups().forEach((m, k) => {
    for (const s of ['a', 'b']) {
      let win = 0,
        vp = 0;
      for (let i = part; i < n; i += cores) {
        const [w, d] = playOne(m, s, i, deck, NEW, OLD);
        win += w;
        vp += d;
      }
      parentPort.postMessage({ k, s, win, vp });
    }
  });
}

if (isMainThread) main();
else work();
