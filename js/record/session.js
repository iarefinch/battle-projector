/**
 * Recording a game: the recording itself, built up phase by phase into a standard game file
 * (docs/game-format.md), so the replay viewer can play it straight away.
 *
 * A recording is plain JSON (it is saved as it is): the game file being built (`game`), plus what the
 * recorder needs to keep going (`live`: every model's wounds, the phase we're in).
 *
 *   RecordSession.create({ id, title, date, board, sides: { a: { player, list, units }, b: … }, first, mission })
 *       units: the side's units as built by SimData.buildArmy (labels, models, weapons)
 *   RecordSession.place(rec, id, { x, y } | 'reserve')   deploy, or arrive from reserves
 *   RecordSession.move(rec, id, { x, y })                a move this phase (one move event per unit and phase)
 *   RecordSession.attack(rec, { u, t, weapon, kind, counts, damages, mortal, fnpSaved })
 *       kind 'shoot' | 'fight'; the damage is allocated (js/record/attack.js), kills are recorded
 *   RecordSession.charge(rec, { u, t, roll, ok })
 *   RecordSession.event(rec, ev)                          a note, stratagem or other event as it is
 *   RecordSession.score(rec, [a, b]) / RecordSession.photo(rec, path)
 *   RecordSession.next(rec)       close this phase, open the next (Command → … → Fight, then the other side)
 *   RecordSession.units(rec)      the live units (models with wounds) for the dice helper and the map
 *   RecordSession.toGame(rec)     the game file as it stands
 *
 * Pure: no page access (shared with tests). Uses SimMission.control for objective control.
 */
(function (root) {
  'use strict';

  const node = typeof module === 'object' && module.exports;
  const SimMission = node ? require('../sim/mission.js') : root.SimMission;
  const RecordAttack = node ? require('./attack.js') : root.RecordAttack;
  const UnitLabels = node ? require('../unit-labels.js') : root.UnitLabels;

  const PHASES = ['Command', 'Movement', 'Shooting', 'Charge', 'Fight'];
  const r2 = v => Math.round(v * 10) / 10;
  const clone = x => JSON.parse(JSON.stringify(x));
  const other = s => (s === 'a' ? 'b' : 'a');

  /** A token id from its label: letters and digits only (INF-A → INFA), unique in the game. */
  function tokenId(label, taken) {
    let id = String(label).replace(/[^A-Za-z0-9]/g, '').toUpperCase() || 'U';
    let n = 2;
    while (taken.has(id)) id = `${id.replace(/\d+$/, '')}${n++}`;
    taken.add(id);
    return id;
  }

  function create(o) {
    const taken = new Set();
    const units = [],
      models = {};
    // Labels from the datasheets, lettered -A, -B where they repeat across both armies (js/unit-labels.js).
    const all = ['a', 'b'].flatMap(s => o.sides[s].units.map(u => ({ s, u })));
    const labels = UnitLabels.assign(all.map(x => x.u.labelBase || x.u.label));
    for (const [i, { s, u }] of all.entries()) {
      const id = tokenId(labels[i], taken);
      units.push({
        id,
        name: u.name,
        label: labels[i],
        side: s,
        w: u.models.reduce((n, m) => n + m.w, 0),
        m: u.models.length,
        pts: u.pts,
        r: u.r,
        list: u.entries,
      });
      models[id] = u.models.map(m => m.w);
    }
    const game = {
      format: 'battle-replay',
      version: 2,
      meta: {
        id: o.id,
        title: o.title,
        date: o.date,
        system: 'Warhammer 40,000 (11th edition)',
        mission: o.mission || '',
        layout: 'as played',
        source: 'Recorded at the table with the Record page',
        first: o.first,
      },
      sides: Object.fromEntries(
        ['a', 'b'].map(s => [s, { player: o.sides[s].player || '', faction: o.sides[s].list.faction, list: o.sides[s].list }]),
      ),
      board: clone(o.board),
      units,
      frames: [],
    };
    const rec = {
      v: 1,
      game,
      live: { models, pos: {}, reserve: {}, first: o.first, round: 0, turn: '', phase: 'Deployment', vp: [0, 0] },
    };
    open(rec);
    return rec;
  }

  // ---------- frames ----------

  const cur = rec => rec.game.frames[rec.game.frames.length - 1];

  /** Each unit's state now, as a frame holds it: position, wounds and models left, r: 1 in reserve. */
  function snapshot(rec) {
    const out = {};
    for (const u of rec.game.units) {
      const ws = rec.live.models[u.id];
      const w = ws.reduce((n, x) => n + Math.max(0, x), 0);
      const m = ws.filter(x => x > 0).length;
      const p = rec.live.pos[u.id];
      if (rec.live.reserve[u.id]) out[u.id] = { x: 0, y: 0, w, m, r: 1 };
      else if (p) out[u.id] = { x: p.x, y: p.y, w, m };
      else if (w <= 0) out[u.id] = { x: 0, y: 0, w: 0, m: 0 };
    }
    return out;
  }

  /** Objective control now (units on the table with Objective Control). */
  function control(rec) {
    const B = rec.game.board,
      live = units(rec).filter(u => u.pos);
    const prev = rec.game.frames.length ? cur(rec).obj : null;
    return SimMission.control(B, live, prev, SimMission.DEFAULTS);
  }

  function refresh(rec) {
    const f = cur(rec);
    f.units = snapshot(rec);
    f.obj = control(rec);
    f.vp = rec.live.vp.slice();
  }

  function open(rec) {
    const L = rec.live;
    rec.game.frames.push({ round: L.round, turn: L.turn, phase: L.phase, vp: L.vp.slice(), obj: [], units: {}, events: [] });
    refresh(rec);
  }

  /** Close this phase and open the next: Deployment → Command … Fight, then the other side; five rounds. */
  function next(rec) {
    const L = rec.live;
    refresh(rec);
    if (L.phase === 'Deployment') {
      L.round = 1;
      L.turn = L.first;
      L.phase = PHASES[0];
    } else {
      const i = PHASES.indexOf(L.phase);
      if (i >= 0 && i < PHASES.length - 1) L.phase = PHASES[i + 1];
      else if (L.turn === L.first) {
        L.turn = other(L.first);
        L.phase = PHASES[0];
      } else {
        L.round++;
        L.turn = L.first;
        L.phase = PHASES[0];
      }
    }
    open(rec);
    return { round: L.round, turn: L.turn, phase: L.phase, over: L.round > 5 };
  }

  // ---------- live units ----------

  /**
   * The game's units with their models' wounds as they are now, in the shape the dice helper reads
   * (the built units from create are kept by the page; here models carry profiles from `built`).
   */
  function units(rec, built) {
    return rec.game.units.map(u => {
      const b = built && built[u.id];
      const ws = rec.live.models[u.id];
      return {
        ...u,
        pos: rec.live.reserve[u.id] ? null : rec.live.pos[u.id] || null,
        kw: b ? b.kw : new Set(),
        fnp: b ? b.fnp : null,
        models: ws.map((w, i) => (b ? { ...b.models[i], w } : { w, profile: { OC: 1, W: 1 }, weapons: [] })),
      };
    });
  }

  // ---------- actions ----------

  function place(rec, id, where) {
    const L = rec.live;
    if (where === 'reserve') {
      L.reserve[id] = true;
      delete L.pos[id];
    } else {
      const wasReserve = !!L.reserve[id];
      delete L.reserve[id];
      L.pos[id] = { x: r2(where.x), y: r2(where.y) };
      if (wasReserve && L.round > 0) cur(rec).events.push({ k: 'arrive', u: id });
    }
    refresh(rec);
  }

  /** A move: from where the unit started this phase to where it is now (dragging again updates it). */
  function move(rec, id, to) {
    const L = rec.live,
      f = cur(rec);
    const from = L.pos[id];
    if (!from) return place(rec, id, to);
    L.pos[id] = { x: r2(to.x), y: r2(to.y) };
    if (L.round > 0) {
      let e = f.events.find(x => (x.k === 'move' || (x.k === 'charge' && x.ok)) && x.u === id && x.from);
      if (!e) {
        e = { k: 'move', u: id, from: [from.x, from.y] };
        f.events.push(e);
      }
      e.to = [L.pos[id].x, L.pos[id].y];
    }
    refresh(rec);
  }

  /**
   * One attack: the counts the players rolled, then the damage allocated to the target's models.
   * built: { id: unit from SimData.buildArmy } for profiles.
   */
  function attack(rec, a, built) {
    const live = units(rec, built);
    const target = live.find(u => u.id === a.t);
    const res = RecordAttack.allocate(target, a.damages || [], { mortal: a.mortal || 0, fnpSaved: a.fnpSaved || 0 });
    rec.live.models[a.t] = target.models.map(m => m.w);
    const f = cur(rec);
    f.events.push({ k: a.kind === 'fight' ? 'fight' : 'shoot', u: a.u, t: a.t, dmg: res.dealt, weapon: a.weapon, rolls: a.counts || {} });
    if (res.destroyed) f.events.push({ k: 'kill', u: a.t, by: a.u });
    refresh(rec);
    return res;
  }

  function charge(rec, c) {
    const L = rec.live;
    const p = L.pos[c.u];
    cur(rec).events.push({ k: 'charge', u: c.u, t: c.t, roll: c.roll, ok: !!c.ok, ...(p ? { from: [p.x, p.y], to: [p.x, p.y] } : {}) });
    refresh(rec);
  }

  function event(rec, ev) {
    cur(rec).events.push(ev);
    refresh(rec);
  }

  function score(rec, vp) {
    rec.live.vp = [Number(vp[0]) || 0, Number(vp[1]) || 0];
    refresh(rec);
  }

  function photo(rec, path) {
    cur(rec).image = path;
  }

  /** The game file as it stands: frames without empty phases (except Deployment), result from the score. */
  function toGame(rec) {
    const g = clone(rec.game);
    g.frames = g.frames.filter((f, i) => f.phase === 'Deployment' || f.events.length || f.image || i === g.frames.length - 1);
    const [a, b] = rec.live.vp;
    g.meta.result = { winner: a > b ? 'a' : b > a ? 'b' : 'draw', score: [a, b] };
    return g;
  }

  const api = { PHASES, create, place, move, attack, charge, event, score, photo, next, units, snapshot, toGame, tokenId };
  if (node) module.exports = api;
  else root.RecordSession = api;
})(this);
