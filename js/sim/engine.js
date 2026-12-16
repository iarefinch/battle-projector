/**
 * The simulator's game loop: deployment, then five battle rounds of movement, shooting, charges
 * and fights, with objective control and scoring at the end of each turn.
 *
 *   SimEngine.play({ board, armies: { a, b }, first, style, brain, seed, record, cfg }) → result
 *
 * `armies.a` / `armies.b` are unit arrays from SimData.buildArmy (they're copied, never changed).
 * With `record: true` the result also carries `frames` in the battle-replay format, so a
 * simulated game can be opened in the Projector like a real one (SimEngine.toReplay).
 *
 * Shared by browser, worker and Node (global `SimEngine`).
 */
(function (root) {
  'use strict';

  const node = typeof module === 'object' && module.exports;
  const SimRng = node ? require('./rng.js') : root.SimRng;
  const SimGeo = node ? require('./geometry.js') : root.SimGeo;
  const SimCombat = node ? require('./combat.js') : root.SimCombat;
  const SimMission = node ? require('./mission.js') : root.SimMission;
  const SimAI = node ? require('./ai.js') : root.SimAI;
  const SimEffects = node ? require('./effects.js') : root.SimEffects;
  const SimAbilities = node ? require('./abilities.js') : root.SimAbilities;
  const SimPlanner = node ? require('./planner.js') : root.SimPlanner;
  const SimMissions = node ? require('./missions.js') : root.SimMissions;
  const UnitLabels = node ? require('../unit-labels.js') : root.UnitLabels;

  const VERSION = 2;
  const other = s => (s === 'a' ? 'b' : 'a');
  const round1 = n => Math.round(n * 10) / 10;
  const woundsLeft = u => u.models.reduce((n, m) => n + Math.max(0, m.w), 0);
  const modelsLeft = u => u.models.filter(m => m.w > 0).length;

  /** Who decides for a side: the planner, or the simple AI it's measured against (`brain` option). */
  const brain = (st, side) => (st.brain[side] === 'simple' ? SimAI : SimPlanner);
  const planned = (st, side) => brain(st, side) === SimPlanner;

  /** Labels unique across both armies: repeats become INF-A, INF-B (js/unit-labels.js). */
  function withLabels(units) {
    const base = units.map(u => u.labelBase || u.label);
    UnitLabels.assign(base).forEach((l, i) => {
      units[i].labelBase = base[i];
      units[i].label = l;
    });
    return units;
  }

  /** Objective control now, with objectives a detachment rule secured. */
  const control = st => SimMission.control(st.board, st.units, st.obj, st.cfg, st.secured);

  /** Start of a phase: statuses (e.g. Afflicted) from where units stand now; stratagems free again. */
  function phaseStart(st) {
    SimEffects.newPhase(st);
    st.phaseFx = {};
    SimEffects.refresh(st);
  }

  /** Deep copy of a unit with fresh per-game state. */
  function freshUnit(u) {
    const c = {
      ...u,
      kw: new Set(u.kw),
      models: u.models.map(m => ({ ...m, profile: { ...m.profile }, weapons: m.weapons })),
    };
    c.move = c.baseMove = Math.min(...c.models.map(m => m.profile.M));
    c.status = {};
    c.mods = { T: 0, Sv: 0, M: 0, OC: 0, hitMelee: 0, hitRanged: 0, givesCover: false, sustained: 0, ...SimAbilities.NONE };
    c.abilities = c.abilities || [];
    c.marks = []; // statuses an attack left on it: [{ status, by }]
    c.pos = { x: 0, y: 0 };
    c.reserve = false;
    c.moved = c.advanced = c.charged = c.fought = c.fellBack = false;
    return c;
  }

  /** Place each side's units in its deployment zone, alternating, spread out. */
  function deploy(st, deployFirst) {
    const order = [];
    const sides = { a: st.units.filter(u => u.side === 'a'), b: st.units.filter(u => u.side === 'b') };
    for (let i = 0; i < Math.max(sides.a.length, sides.b.length); i++) {
      for (const s of [deployFirst, other(deployFirst)]) if (sides[s][i]) order.push(sides[s][i]);
    }
    const halves = {
      a: [
        [0, 0],
        [st.board.w / 2 - 6, 0],
        [st.board.w / 2 - 6, st.board.h],
        [0, st.board.h],
      ],
      b: [
        [st.board.w / 2 + 6, 0],
        [st.board.w, 0],
        [st.board.w, st.board.h],
        [st.board.w / 2 + 6, st.board.h],
      ],
    };
    for (const u of order) {
      const zone = (st.board.zones && st.board.zones[u.side]) || halves[u.side];
      let best = null,
        bestScore = -Infinity; // a crowded zone may only offer overlapping spots: still take the best
      for (let k = 0; k < 24; k++) {
        // a few tries; keep the spot furthest from friends
        let p = SimGeo.randomIn(zone, st.rng, st.board, u.r);
        if (planned(st, u.side)) {
          // Infiltrators may stand anywhere more than 8" from enemies and their zone.
          if (u.infiltrators && k % 2) {
            const q = { x: u.r + st.rng.next() * (st.board.w - 2 * u.r), y: u.r + st.rng.next() * (st.board.h - 2 * u.r) };
            const foeZone = (st.board.zones && st.board.zones[other(u.side)]) || halves[other(u.side)];
            const clear =
              !SimGeo.inside(q, foeZone) &&
              foeZone.every((c, i) => SimGeo.toSegment(q, { x: c[0], y: c[1] }, { x: foeZone[(i + 1) % foeZone.length][0], y: foeZone[(i + 1) % foeZone.length][1] }) - u.r > 8) &&
              st.units.every(v => v.side === u.side || !v.placed || SimGeo.dist(q, v.pos) - u.r - v.r > 8);
            if (clear) p = q;
          }
          const score = SimPlanner.deployScore(st, u, p);
          if (score > bestScore) {
            bestScore = score;
            best = p;
          }
          continue;
        }
        const near = st.units.filter(v => v !== u && v.placed && v.side === u.side);
        const score = near.length ? Math.min(...near.map(v => SimGeo.dist(p, v.pos) - v.r - u.r)) : 99;
        if (score > bestScore) {
          bestScore = score;
          best = p;
        }
        if (score > 4) break;
      }
      u.pos = best;
      u.placed = true;
    }
  }

  /**
   * Snapshot of the board for a replay frame. Phases where nothing happened are left out, so the
   * replay doesn't fill up with empty steps; an end of turn is kept when the score or control changed.
   */
  function frame(st, side, phase, events) {
    if (!st.record) return;
    const key = JSON.stringify([st.vp, st.obj]);
    const changed = key !== st.lastKey;
    st.lastKey = key;
    if (!events.length && phase !== 'Deployment' && !(phase === 'End of turn' && changed)) return;
    const units = {};
    for (const u of st.units)
      units[u.id] = { x: round1(u.pos.x), y: round1(u.pos.y), w: woundsLeft(u), m: modelsLeft(u), r: 0 };
    st.frames.push({
      round: st.round,
      turn: side,
      phase,
      vp: [st.vp.a, st.vp.b],
      obj: st.obj.slice(),
      units,
      events,
      say: [],
    });
  }

  /**
   * Record a destroyed unit. With a Chapter Approved mission the secondaries score at the end of the turn
   * (js/sim/missions.js); with simple scoring the killer scores kill points now.
   */
  function killed(st, v, by, events) {
    if (SimAbilities.returns(st, v, events)) return; // back on its feet: not destroyed yet
    if (by.side === v.side) by = { id: by.id, side: other(v.side) }; // its own doing: the enemy scores it
    events.push({ k: 'kill', u: v.id, by: by.id });
    st.lost[v.side].push(v.id);
    if (st.ms) return SimMissions.onKill(st, v, by);
    const s = by.side,
      add = SimMission.secondary(st.secondary[s], st.cfg);
    st.secondary[s] += add;
    st.vp[s] += add;
  }

  /** Record a death and let it go off (Deadly Demise), which can destroy others in turn. */
  function destroyed(st, v, by, events) {
    killed(st, v, by, events);
    if (SimCombat.isDead(v)) SimAbilities.demise(st, v, events, (x, y) => destroyed(st, x, y, events));
  }

  /** Scout moves before the first turn, the player who goes first starting. */
  function scouts(st, first) {
    for (const side of [first, other(first)]) {
      if (!planned(st, side)) continue;
      const events = [];
      for (const u of st.units.filter(x => x.side === side && x.scouts)) {
        const to = SimPlanner.scoutMove(st, u);
        if (!to) continue;
        events.push({ k: 'move', u: u.id, from: [round1(u.pos.x), round1(u.pos.y)], to: [round1(to.x), round1(to.y)] });
        u.pos = to;
      }
      st.obj = control(st);
      frame(st, side, 'Scout moves', events);
    }
  }

  // ---------- phases ----------

  /** Command phase: Command Points, secured objectives and command stratagems (js/sim/effects.js). */
  function command(st, side) {
    const events = [];
    phaseStart(st);
    if (st.ms) SimMissions.turnStart(st, side);
    SimEffects.commandPhase(st, side, events);
    if (st.ms) {
      st.obj = control(st);
      SimMissions.command(st, side, events);
    }
    frame(st, side, 'Command', events);
  }

  function movement(st, side) {
    const events = [];
    phaseStart(st);
    const orders = brain(st, side).planMovement(st, side);
    if (st.record && planned(st, side)) {
      const plan = SimPlanner.describe(st, side, orders);
      if (plan) events.push({ k: 'note', name: plan });
    }
    for (const u of st.units) {
      const o = orders[u.id];
      if (!o) continue;
      const from = { ...u.pos };
      const extra = o.advance ? SimAbilities.advanceRoll(st, u) : 0;
      let to = SimGeo.toward(from, o.to, u.move + extra, o.stopGap !== undefined ? 0 : 0);
      if (o.stopGap !== undefined) {
        // Stop `stopGap` inches (edge to edge) short of the nearest enemy at the destination.
        const v = st.units.find(x => x.side !== side && SimGeo.dist(x.pos, o.to) < 0.01);
        const keep = v ? u.r + v.r + o.stopGap : 0;
        to = SimGeo.toward(from, o.to, u.move + extra, keep);
      }
      to = SimGeo.clamp(st.board, to, u.r);
      // Enemy units are in the way unless it can Fly: stop in front of them.
      if (!u.fly) {
        const foes = st.units.filter(v => v.side !== side && SimAI.active(v));
        for (let t = 0.9; t > 0 && !SimGeo.pathClear(from, to, foes); t -= 0.1)
          to = { x: from.x + (to.x - from.x) * t, y: from.y + (to.y - from.y) * t };
      }
      // Never end a normal move within engagement range of an enemy: back off along the path.
      for (let t = 1; t >= 0; t -= 0.1) {
        const p = { x: from.x + (to.x - from.x) * t, y: from.y + (to.y - from.y) * t };
        if (
          !st.units.some(
            v => v.side !== side && SimAI.active(v) && SimGeo.dist(p, v.pos) - u.r - v.r < SimGeo.ENGAGEMENT,
          )
        ) {
          to = p;
          break;
        }
        if (t < 0.05) to = from;
      }
      const d = SimGeo.dist(from, to);
      if (d > 0.2) {
        u.moved = true;
        u.advanced = !!o.advance;
        u.fellBack = !!o.fallBack;
        u.pos = to;
        events.push({
          k: 'move',
          u: u.id,
          from: [round1(from.x), round1(from.y)],
          to: [round1(to.x), round1(to.y)],
        });
      }
    }
    for (const u of st.units.filter(x => x.side === side && SimAI.active(x)))
      SimAbilities.strike(st, u, 'moved', events, { onKill: (v, by) => destroyed(st, v, by, events) });
    st.obj = control(st);
    frame(st, side, 'Movement', events);
  }

  function shooting(st, side) {
    const events = [];
    phaseStart(st);
    for (const u of st.units.filter(x => x.side === side && SimAI.active(x))) {
      const onKill = (v, by) => destroyed(st, v, by, events);
      const aim = () => {
        if (!locked) return brain(st, side).shootingTarget(st, u);
        const foes = st.units.filter(v => v.side !== side && SimAI.active(v) && SimGeo.gap(u, v) <= SimGeo.ENGAGEMENT);
        return foes.length ? SimPlanner.fightTarget(st, u, foes) : null;
      };
      // Units in combat only shoot Pistols and other close-quarters weapons, at what they're fighting.
      const locked = SimAI.engaged(st, u);
      if (u.fellBack && !u.actsAfterAdvance && !u.actsAfterFallBack) continue;
      if (!locked)
        SimAbilities.strike(st, u, 'shoot', events, { onKill, value: v => v.pts / Math.max(1, woundsLeft(v)) + Math.min(6, woundsLeft(v)) });
      if (SimCombat.isDead(u)) continue;
      let groups = SimAI.weaponGroups(u, 'ranged');
      if (locked) groups = groups.filter(g => g.weapon.flags.pistol);
      if (u.advanced && !u.actsAfterAdvance) groups = groups.filter(g => g.weapon.flags.assault);
      if (!groups.length) continue;
      let target = aim();
      if (!target) continue;
      const before = target;
      let slain = 0;
      let dealt = 0;
      for (const g of groups) {
        if (!target || SimCombat.isDead(target)) {
          if (dealt) events.push({ k: 'shoot', u: u.id, t: target.id, dmg: dealt });
          dealt = 0;
          target = aim();
          if (!target) break;
        }
        const distance = SimGeo.gap(u, target);
        if (distance > g.weapon.range) continue;
        const cover = SimGeo.hasCover(st.board, u, target);
        SimEffects.pick(st, u, target);
        const res = SimCombat.attack(g.weapon, g.count, target, {
          rng: st.rng,
          distance,
          stationary: !u.moved,
          cover,
          mods: SimEffects.attackMods(st, u, target, 'shooting', groups, events, cover),
        });
        dealt += res.lost;
        slain += res.slain;
        if (SimCombat.isDead(target)) {
          events.push({ k: 'shoot', u: u.id, t: target.id, dmg: dealt });
          dealt = 0;
          destroyed(st, target, u, events);
          target = null;
        }
      }
      if (target && dealt) events.push({ k: 'shoot', u: u.id, t: target.id, dmg: dealt });
      else if (target && !dealt) events.push({ k: 'shoot', u: u.id, t: target.id, dmg: 0 });
      if (!SimCombat.isDead(before)) {
        SimAbilities.afterAttack(st, u, before, slain, true, events);
        SimAbilities.strike(st, u, 'shot', events, { onKill, target: before });
      }
      SimAbilities.hazard(st, u, groups, events, onKill);
    }
    st.obj = control(st);
    frame(st, side, 'Shooting', events);
  }

  /** One declared charge: roll 2D6 and, if it's enough, move into engagement. */
  function chargeAt(st, u, v, events) {
    const need = SimGeo.gap(u, v) - SimGeo.ENGAGEMENT; // must end within engagement range
    const roll = SimAbilities.chargeRoll(st, u, need);
    const ok = roll >= need;
    const from = { ...u.pos };
    SimEffects.pick(st, u, v);
    if (ok) {
      u.pos = SimGeo.toward(u.pos, v.pos, 99, u.r + v.r + 0.5);
      u.charged = true;
    }
    events.push({
      k: 'charge',
      u: u.id,
      t: v.id,
      roll,
      ok,
      from: [round1(from.x), round1(from.y)],
      to: [round1(u.pos.x), round1(u.pos.y)],
    });
    if (ok) SimAbilities.strike(st, u, 'charged', events, { target: v, onKill: (x, by) => destroyed(st, x, by, events) });
  }

  function charge(st, side) {
    const events = [];
    phaseStart(st);
    const mind = brain(st, side);
    const strat = u => SimEffects.chargeStrat(st, u, allow => mind.chargeTarget(st, u, allow), events);
    if (planned(st, side)) {
      // One charge at a time, thinking again after every roll.
      const tried = new Set();
      for (let c = SimPlanner.nextCharge(st, side, tried); c; c = SimPlanner.nextCharge(st, side, tried)) {
        tried.add(c.u.id);
        chargeAt(st, c.u, c.v, events);
      }
      for (const u of st.units.filter(x => x.side === side && SimAI.active(x) && !tried.has(x.id))) {
        const v = strat(u);
        if (v) chargeAt(st, u, v, events);
      }
    } else
      for (const u of st.units.filter(x => x.side === side && SimAI.active(x))) {
        const v = mind.chargeTarget(st, u) || strat(u);
        if (v) chargeAt(st, u, v, events);
      }
    st.obj = control(st);
    frame(st, side, 'Charge', events);
  }

  /** One unit fights: picks the engaged enemy it hurts most and attacks with its melee weapons. */
  function fightWith(st, u, events) {
    const foes = st.units.filter(
      v => v.side !== u.side && SimAI.active(v) && SimGeo.gap(u, v) <= SimGeo.ENGAGEMENT,
    );
    if (!foes.length || SimCombat.isDead(u)) return;
    const target = planned(st, u.side)
      ? SimPlanner.fightTarget(st, u, foes)
      : foes.reduce((a, b) => (SimAI.power(st, u, a, 'melee') >= SimAI.power(st, u, b, 'melee') ? a : b));
    let dealt = 0,
      slain = 0;
    const groups = SimAbilities.burst(st, u, SimAI.weaponGroups(u, 'melee'), target, events);
    const mods = SimEffects.attackMods(st, u, target, 'fight', groups, events);
    for (const g of groups) {
      if (SimCombat.isDead(target)) break;
      const res = SimCombat.attack(g.weapon, g.count, target, { rng: st.rng, distance: 0, mods });
      dealt += res.lost;
      slain += res.slain;
    }
    events.push({ k: 'fight', u: u.id, t: target.id, dmg: dealt });
    u.fought = true;
    SimAbilities.afterAttack(st, u, target, slain, false, events);
    if (!SimCombat.isDead(target)) return;
    u.madeKill = true;
    destroyed(st, target, u, events);
    if (SimCombat.isDead(u)) return;
    const next = SimEffects.afterKill(st, u, 'fight', events, x => brain(st, u.side).chargeTarget(st, x, () => true));
    if (next) chargeAt(st, next.unit, next.target, events);
  }

  function fight(st, side) {
    const events = [];
    phaseStart(st);
    const engagedNow = s =>
      st.units.filter(x => x.side === s && SimAI.active(x) && !x.fought && SimAI.engaged(st, x));
    // Fights First step: units that charged and units with Fights First, the active player's first, then the
    // other player's. Then the remaining units alternate, starting with the player whose turn it isn't.
    const pickNext = (s, test = () => true) => {
      const ready = engagedNow(s).filter(test);
      return planned(st, s) ? SimPlanner.fightNext(st, ready) : ready[0] || null;
    };
    for (const [s, test] of [
      [side, x => x.charged || x.fightsFirst],
      [other(side), x => x.fightsFirst],
    ])
      for (let guard = 0, u = pickNext(s, test); u && guard < 40; guard++, u = pickNext(s, test)) fightWith(st, u, events);
    let turn = other(side);
    for (let guard = 0; guard < 40; guard++) {
      const next = pickNext(turn);
      if (!next && !engagedNow(other(turn)).length) break;
      if (next) fightWith(st, next, events);
      turn = other(turn);
    }
    st.obj = control(st);
    if (events.length || st.record) frame(st, side, 'Fight', events);
  }

  function endOfTurn(st, side) {
    st.obj = control(st);
    if (st.ms) {
      const events = [];
      SimMissions.endOfTurn(st, side, events);
      return frame(st, side, 'End of turn', events);
    }
    const add = SimMission.primary(side, st.round, st.obj, st.primary[side], st.cfg);
    st.primary[side] += add;
    st.vp[side] += add;
    frame(
      st,
      side,
      'End of turn',
      add ? [{ k: 'note', name: `${st.names[side]} score ${add} primary` }] : [],
    );
  }

  /**
   * Play one game. Returns { winner, vp, primary, secondary, lost, rounds, seed, frames?, units? }.
   */
  function play(opts) {
    const cfg = { ...SimMission.DEFAULTS, ...(opts.cfg || {}) };
    const st = {
      board: opts.board,
      cfg,
      record: !!opts.record,
      rng: SimRng.create(opts.seed >>> 0),
      style: { a: 'balanced', b: 'balanced', ...(opts.style || {}) },
      brain: { a: 'planner', b: 'planner', ...(opts.brain || {}) },
      names: { a: opts.names?.a || 'Side A', b: opts.names?.b || 'Side B' },
      units: withLabels([...opts.armies.a, ...opts.armies.b].map(freshUnit)),
      vp: { a: 0, b: 0 },
      primary: { a: 0, b: 0 },
      secondary: { a: 0, b: 0 },
      battleReady: { a: 0, b: 0 },
      lost: { a: [], b: [] },
      cp: { a: 0, b: 0 },
      secured: { a: [], b: [] }, // objectives a detachment rule keeps with its side
      rangeBonus: { a: 0, b: 0 }, // inches added to a side's status range (e.g. Plaguesurge)
      stratsUsed: { a: [], b: [] },
      obj: [],
      frames: [],
      round: 0,
    };
    // A Chapter Approved mission (js/sim/missions.js); without one, simple scoring (cfg).
    if (opts.mission && opts.mission.deck) SimMissions.setup(st, opts.mission);
    const first = opts.first === 'b' ? 'b' : 'a';
    deploy(st, opts.deployFirst || first);
    st.obj = SimMission.control(st.board, st.units, null, cfg);
    phaseStart(st);
    frame(st, '', 'Deployment', []);
    scouts(st, first);

    let rounds = 0;
    for (st.round = 1; st.round <= cfg.rounds; st.round++) {
      rounds = st.round;
      for (const side of [first, other(first)]) {
        st.units.forEach(u => {
          if (u.side === side) u.moved = u.advanced = u.charged = u.fellBack = false;
          u.marks = u.marks.filter(m => m.by !== side); // marks last until their side's next turn
          u.fought = false;
        });
        command(st, side);
        movement(st, side);
        shooting(st, side);
        charge(st, side);
        fight(st, side);
        endOfTurn(st, side);
        if (
          !st.units.some(u => u.side === 'a' && SimAI.active(u)) ||
          !st.units.some(u => u.side === 'b' && SimAI.active(u))
        )
          break;
      }
      if (
        !st.units.some(u => u.side === 'a' && SimAI.active(u)) ||
        !st.units.some(u => u.side === 'b' && SimAI.active(u))
      )
        break;
    }
    if (st.ms) {
      const events = [];
      SimMissions.endOfBattle(st, events);
      if (events.length) frame(st, '', 'End of battle', events);
    }
    const winner = st.vp.a > st.vp.b ? 'a' : st.vp.b > st.vp.a ? 'b' : 'draw';
    const out = {
      winner,
      vp: [st.vp.a, st.vp.b],
      primary: [st.primary.a, st.primary.b],
      secondary: [st.secondary.a, st.secondary.b],
      lost: st.lost,
      rounds,
      first,
      seed: opts.seed >>> 0,
      strats: [st.stratsUsed.a, st.stratsUsed.b], // stratagems each side used, in order
      battleReady: [st.battleReady.a, st.battleReady.b],
      mission: st.ms ? SimMissions.summary(st) : null, // primaries and VP per secondary card
    };
    if (st.record) {
      out.frames = st.frames;
      out.units = st.units;
    }
    return out;
  }

  /**
   * A recorded game as a battle-replay file (docs/game-format.md), ready for the Projector.
   * `info`: { board, lists: { a, b }, names, colors, boardName, style, brain, cfg }.
   */
  function toReplay(result, info) {
    const date = new Date().toISOString().slice(0, 10);
    const sideInfo = s => ({
      player: 'Simulated',
      faction: info.names[s],
      color: info.colors?.[s] || (s === 'a' ? '#6f8a2a' : '#b98a1f'),
      ...(info.lists?.[s]
        ? { list: info.lists[s], detachment: info.lists[s].detachments?.[0]?.name || '' }
        : {}),
    });
    return {
      format: 'battle-replay',
      version: 2,
      meta: {
        id: `sim-${date}-${result.seed}`,
        title: `Simulation: ${info.names.a} vs ${info.names.b}`,
        date,
        system: 'Warhammer 40,000 (simulated)',
        mission: result.mission
          ? `Chapter Approved: ${result.mission.a.primary} / ${result.mission.b.primary}`
          : 'Simulated: generic primary and kill points',
        deployment: info.boardName || '',
        layout: info.boardName ? 'from a played game' : '',
        source: `Simulated by Battle Projector (simulator v${VERSION}), seed ${result.seed}, styles ${info.style?.a || 'balanced'} / ${info.style?.b || 'balanced'}, run by ${info.brain?.a || 'planner'} / ${info.brain?.b || 'planner'}. An approximation, not a prediction.`,
        result: { winner: result.winner, score: result.vp },
        first: result.first,
      },
      sides: { a: sideInfo('a'), b: sideInfo('b') },
      board: info.board,
      units: result.units.map(u => ({
        id: u.id,
        name: u.name,
        label: u.label,
        side: u.side,
        w: u.startW,
        m: u.startM,
        pts: u.pts,
        r: Math.round(u.r * 10) / 10,
        list: u.entries,
      })),
      rounds: [],
      frames: result.frames,
    };
  }

  const api = { VERSION, play, toReplay };
  if (node) module.exports = api;
  else root.SimEngine = api;
})(this);
