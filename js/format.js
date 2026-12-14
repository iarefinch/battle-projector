/**
 * Battle-replay file format: version constant, migration and validation.
 *
 * Shared by the viewer (as the global `BattleFormat`) and by the Node tools
 * in tools/ (via require). Has no dependencies and touches no DOM.
 * The format itself is described in docs/game-format.md; keep the two in step.
 */
(function (root) {
  'use strict';

  const FORMAT = 'battle-replay';
  const VERSION = 2;
  const SIDES = ['a', 'b'];
  const EVENT_KINDS = [
    'move',
    'arrive',
    'shoot',
    'charge',
    'fight',
    'kill',
    'strat',
    'ability',
    'explode',
    'leave',
    'note',
  ];

  /** "2026-12-07 Death Guard vs Emperor's Children" -> "2026-12-07-death-guard-vs-emperors-children" */
  const slug = s =>
    String(s || '')
      .toLowerCase()
      .normalize('NFKD')
      .replace(/[̀-ͯ]/g, '')
      .replace(/['’]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '');

  /**
   * One function per version step. MIGRATIONS[n] turns a version-n file into
   * version n+1. Each step edits the object in place and returns it.
   */
  const MIGRATIONS = {
    1(g) {
      g.meta = g.meta || {};
      // Every game gets a stable id; it matches the file name in games/.
      if (!g.meta.id) g.meta.id = slug([g.meta.date, g.meta.title].filter(Boolean).join(' ')) || 'game';
      // Secondaries were one comma-separated string; now a list.
      for (const s of SIDES) {
        const side = g.sides && g.sides[s];
        if (side && typeof side.secondaries === 'string') {
          side.secondaries = side.secondaries
            .split(',')
            .map(x => x.trim())
            .filter(Boolean);
        }
      }
      // Per-round scores were [primary, secondary] pairs under "scores"; now named fields under "rounds".
      if (Array.isArray(g.scores)) {
        g.rounds = g.scores.map(s => ({
          round: s.round,
          a: { primary: s.a[0], secondary: s.a[1] },
          b: { primary: s.b[0], secondary: s.b[1] },
        }));
        delete g.scores;
      }
      g.version = 2;
      return g;
    },
  };

  /** Upgrade a game object of any older version to VERSION. Throws on files it can't read. */
  function migrate(g) {
    if (!g || g.format !== FORMAT)
      throw new Error(`This is not a ${FORMAT} file: "format" should be "${FORMAT}".`);
    let v = Number(g.version) || 1;
    if (v > VERSION)
      throw new Error(`This file is version ${v}; this viewer reads up to version ${VERSION}.`);
    while (v < VERSION) {
      g = MIGRATIONS[v](g);
      v = g.version;
    }
    return g;
  }

  /**
   * Check a (migrated) game for mistakes a viewer or a tool would trip over.
   * Returns { errors: [...], warnings: [...] }; each entry is a short message with a path.
   */
  function validate(g) {
    const errors = [],
      warnings = [];
    const err = (path, msg) => errors.push(`${path}: ${msg}`);
    const warn = (path, msg) => warnings.push(`${path}: ${msg}`);
    const isNum = x => typeof x === 'number' && isFinite(x);
    const isPair = x => Array.isArray(x) && x.length === 2 && x.every(isNum);

    if (!g || typeof g !== 'object') return { errors: ['(root): not an object'], warnings };
    if (g.format !== FORMAT) err('format', `should be "${FORMAT}"`);
    if (g.version !== VERSION) err('version', `should be ${VERSION} (run it through migrate first)`);

    const m = g.meta || {};
    if (!m.id || m.id !== slug(m.id))
      err('meta.id', 'needs a lowercase id made of letters, digits and dashes');
    if (!m.title) warn('meta.title', 'missing');
    if (m.date && !/^\d{4}-\d{2}-\d{2}$/.test(m.date)) err('meta.date', 'should be YYYY-MM-DD');
    if (m.result) {
      if (m.result.winner && !['a', 'b', 'draw'].includes(m.result.winner))
        err('meta.result.winner', 'should be "a", "b" or "draw"');
      if (m.result.score && !isPair(m.result.score)) err('meta.result.score', 'should be [a, b]');
    }

    for (const s of SIDES) {
      const side = (g.sides || {})[s];
      if (!side) {
        err(`sides.${s}`, 'missing');
        continue;
      }
      if (!side.faction) err(`sides.${s}.faction`, 'missing');
      if (side.color && !/^#[0-9a-f]{3,8}$/i.test(side.color))
        err(`sides.${s}.color`, 'should be a hex colour');
      if (side.secondaries && !Array.isArray(side.secondaries))
        err(`sides.${s}.secondaries`, 'should be a list');
      if (side.list !== undefined) {
        const l = side.list;
        if (!l || !Array.isArray(l.units))
          err(`sides.${s}.list`, 'should be an army list with units (docs/army-list-format.md)');
        else if (!isNum(l.points)) warn(`sides.${s}.list.points`, 'missing');
      }
    }

    const b = g.board || {};
    if (!isNum(b.w) || !isNum(b.h)) err('board', 'needs numeric w and h (inches)');
    const onBoard = (x, y, slack = 2) => x >= -slack && y >= -slack && x <= b.w + slack && y <= b.h + slack;
    (b.objectives || []).forEach((o, i) => {
      if (!onBoard(o.x, o.y, 0)) err(`board.objectives[${i}]`, 'is off the board');
    });

    const units = {};
    (g.units || []).forEach((u, i) => {
      const p = `units[${i}]`;
      if (!u.id) return err(p, 'needs an id');
      if (units[u.id]) err(p, `duplicate id "${u.id}"`);
      units[u.id] = u;
      if (!SIDES.includes(u.side)) err(`${p}.side`, 'should be "a" or "b"');
      if (!(u.w >= 1)) err(`${p}.w`, 'starting wounds should be 1 or more');
      if (!(u.m >= 1)) err(`${p}.m`, 'starting models should be 1 or more');
      if (u.datasheet !== undefined && typeof u.datasheet !== 'string')
        err(`${p}.datasheet`, 'should be a library key like "death-guard/plague-marines"');
    });
    if (!Object.keys(units).length) err('units', 'no units');

    // Links from game units to army list entries (units[].list): valid indexes, each entry used once, points add up.
    for (const side of SIDES) {
      const list = (g.sides || {})[side] && g.sides[side].list;
      const seen = new Map();
      (g.units || []).forEach((u, i) => {
        if (u.list === undefined || u.side !== side) return;
        const p = `units[${i}].list`;
        if (!list || !Array.isArray(list.units))
          return err(p, `links to an army list, but sides.${side} has none`);
        if (!Array.isArray(u.list) || !u.list.length) return err(p, 'should be a list of entry indexes');
        let pts = 0;
        for (const ix of u.list) {
          const e = list.units[ix];
          if (!e) {
            err(p, `no list entry ${ix}`);
            continue;
          }
          if (seen.has(ix)) err(p, `entry ${ix} (${e.name}) is already linked to ${seen.get(ix)}`);
          seen.set(ix, u.id);
          pts += e.points;
        }
        if (u.pts && pts !== u.pts) warn(p, `linked entries add up to ${pts} points, the unit says ${u.pts}`);
      });
      if (list && Array.isArray(list.units) && seen.size && seen.size < list.units.length) {
        warn(
          `sides.${side}.list`,
          `${list.units.length - seen.size} list entr${list.units.length - seen.size === 1 ? 'y is' : 'ies are'} not linked to a unit`,
        );
      }
    }

    const unitRef = (p, id) => {
      if (id !== undefined && !units[id]) err(p, `unknown unit "${id}"`);
    };
    if (!Array.isArray(g.frames) || !g.frames.length) err('frames', 'no frames');
    (g.frames || []).forEach((f, i) => {
      const p = `frames[${i}]`;
      if (!Number.isInteger(f.round) || f.round < 0)
        err(`${p}.round`, 'should be 0 (pre-game) or a round number');
      if (f.turn && !SIDES.includes(f.turn)) err(`${p}.turn`, 'should be "a", "b" or empty');
      if (f.vp && !isPair(f.vp)) err(`${p}.vp`, 'should be [a, b]');
      if (i > 0 && f.round < g.frames[i - 1].round) warn(`${p}.round`, 'goes back a round');
      for (const id in f.units || {}) {
        const s = f.units[id];
        unitRef(`${p}.units`, id);
        if (!isNum(s.x) || !isNum(s.y)) err(`${p}.units.${id}`, 'needs x and y');
        else if (!s.r && !onBoard(s.x, s.y)) warn(`${p}.units.${id}`, 'is off the board'); // units in reserve (r: 1) sit off the board
        if (units[id] && s.w > units[id].w)
          warn(`${p}.units.${id}.w`, 'more wounds than the unit starts with');
      }
      (f.events || []).forEach((e, j) => {
        const q = `${p}.events[${j}]`;
        if (!EVENT_KINDS.includes(e.k)) err(`${q}.k`, `unknown kind "${e.k}"`);
        unitRef(`${q}.u`, e.u);
        unitRef(`${q}.t`, e.t);
        unitRef(`${q}.by`, e.by);
        if (e.from && !isPair(e.from)) err(`${q}.from`, 'should be [x, y]');
        if (e.to && !isPair(e.to)) err(`${q}.to`, 'should be [x, y]');
      });
      if (f.image !== undefined && typeof f.image !== 'string') err(`${p}.image`, 'should be a path or URL');
    });

    (g.rounds || []).forEach((r, i) => {
      if (!Number.isInteger(r.round)) err(`rounds[${i}].round`, 'missing');
      for (const s of SIDES)
        if (r[s] && ['primary', 'secondary'].some(k => r[s][k] !== undefined && !isNum(r[s][k])))
          err(`rounds[${i}].${s}`, 'primary and secondary should be numbers');
    });

    return { errors, warnings };
  }

  /**
   * A game's entry in the replays library (games/index.json, and the save service's list): just what
   * the library shows and filters on, so the index stays small however many games there are.
   */
  function summary(g, file) {
    const side = s => (g.sides && g.sides[s]) || {};
    const r = (g.meta && g.meta.result) || {};
    return {
      id: g.meta.id,
      title: g.meta.title,
      date: g.meta.date || '',
      file,
      factions: [side('a').faction || '', side('b').faction || ''],
      players: [side('a').player || '', side('b').player || ''],
      detachments: [side('a').detachment || '', side('b').detachment || ''],
      mission: g.meta.mission || '',
      deployment: g.meta.deployment || '',
      score: r.score || null,
      winner: r.winner || '',
    };
  }

  const api = { FORMAT, VERSION, SIDES, EVENT_KINDS, slug, migrate, validate, summary };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.BattleFormat = api;
})(this);
