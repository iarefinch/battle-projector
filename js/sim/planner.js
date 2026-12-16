/**
 * The planner: an army-level opponent for the simulator.
 *
 * Where js/sim/ai.js decides unit by unit, the planner looks at the whole army, in this order:
 *   1. Strikes: which enemy units are worth charging, and with which units together (js/sim/evaluate.js, trade).
 *   2. Jobs for everyone else: each unit tries a set of spots (objectives, firing positions, hiding places, staying
 *      put or falling back) and takes the one worth most VP given what the others are doing. Two passes, so early
 *      choices can adapt to later ones.
 *   3. In the Charge phase strikes are worked out again from where units really are, one charge at a time.
 *   4. In the Fight phase the unit that gains most from striking now goes first.
 *
 * A play style is a set of weights (STYLES): how much points, objectives, safety and denying the enemy count.
 * The planner has the same entry points as SimAI, so the engine can use either (`brain` option).
 * Shared by browser, worker and Node (global `SimPlanner`).
 */
(function (root) {
  'use strict';

  const node = typeof module === 'object' && module.exports;
  const SimGeo = node ? require('./geometry.js') : root.SimGeo;
  const SimMission = node ? require('./mission.js') : root.SimMission;
  const SimAreas = node ? require('./areas.js') : root.SimAreas;
  const SimEffects = node ? require('./effects.js') : root.SimEffects;
  const SimAI = node ? require('./ai.js') : root.SimAI;
  const SimEval = node ? require('./evaluate.js') : root.SimEval;

  /**
   * points     VP per army point of a unit destroyed or lost       kills    mission VP for kills
   * objective  how much holding and taking objectives counts       deny     the enemy's mission VP
   * danger     how much units avoid being hit next turn            future   getting into position for later turns
   * strike     net VP a charge must promise
   * pace       how much of a goal's value is left per turn it's away       backup   helping to hold a contested objective
   */
  const STYLES = {
    balanced: {
      points: 0.05,
      kills: 1,
      objective: 1.5,
      deny: 0.6,
      danger: 0.2,
      future: 1.3,
      strike: -0.8,
      pace: 0.7,
      backup: 0.5,
    },
    aggressive: {
      points: 0.06,
      kills: 1.5,
      objective: 1,
      deny: 0.4,
      danger: 0.05,
      future: 1.9,
      strike: -1.5,
      pace: 0.75,
      backup: 0.4,
    },
    objectives: {
      points: 0.04,
      kills: 0.8,
      objective: 2.2,
      deny: 1,
      danger: 0.25,
      future: 1.2,
      strike: -0.3,
      pace: 0.7,
      backup: 0.8,
    },
    cautious: {
      points: 0.05,
      kills: 1,
      objective: 1.3,
      deny: 0.6,
      danger: 0.8,
      future: 1,
      strike: 0.2,
      pace: 0.65,
      backup: 0.5,
    },
  };
  const styleOf = (st, side) => STYLES[st.style[side]] || STYLES.balanced;

  function context(st, side) {
    const ctx = SimEval.build(st, side, styleOf(st, side));
    const here = new Map();
    ctx.start = new Map(ctx.mine.map(u => [u.id, { ...u.pos }]));
    ctx.here = u => {
      if (!here.has(u.id)) here.set(u.id, SimEval.danger(ctx, u, ctx.start.get(u.id) || u.pos));
      return here.get(u.id);
    };
    // The most Objective Control the enemy could bring to an objective next turn.
    const near = new Map();
    ctx.pressure = i => {
      if (!near.has(i)) {
        const o = st.board.objectives[i];
        near.set(
          i,
          ctx.foes.reduce(
            (n, v) =>
              n + (SimGeo.dist(v.pos, o) - v.r - st.cfg.controlRange <= v.move + 2 ? SimMission.oc(v) : 0),
            0,
          ),
        );
      }
      return near.get(i);
    };
    return ctx;
  }

  const engagedFoes = (ctx, u) => ctx.foes.filter(v => SimGeo.gap(u, v) <= SimGeo.ENGAGEMENT);

  // ---------- strikes ----------

  /**
   * The best joint charge: { v, group: [{ u, odds }], net }, or null. `gapOf(u, v)` is the charge distance each unit
   * would face (after moving, when planning movement). Units are added while the group's net value grows; the best
   * group seen wins, so a pair can be worth it when neither unit alone would be.
   */
  function bestStrike(ctx, units, gapOf, allowed = () => true) {
    let best = null;
    for (const v of ctx.foes) {
      const engaged = ctx.mine
        .filter(f => !units.includes(f) && SimGeo.gap(f, v) <= SimGeo.ENGAGEMENT)
        .reduce((n, f) => n + ctx.melee(f, v), 0);
      const pool = [];
      for (const u of units) {
        if (!allowed(u, v)) continue;
        const gap = gapOf(u, v);
        if (gap > 14) continue;
        const odds = SimEval.chargeOdds(u, gap);
        if (odds >= 0.2 && ctx.melee(u, v) > 0.4) pool.push({ u, odds });
      }
      pool.sort(
        (x, y) =>
          (y.odds * ctx.melee(y.u, v)) / ctx.value(y.u) - (x.odds * ctx.melee(x.u, v)) / ctx.value(x.u),
      );
      const group = [];
      for (const c of pool.slice(0, 4)) {
        group.push(c);
        const net = SimEval.trade(ctx, group, v, engaged);
        if (net > ctx.w.strike && (!best || net > best.net + 0.15)) best = { v, group: group.slice(), net };
      }
    }
    return best;
  }

  // ---------- movement ----------

  /** Can u stand at p: on the board, out of engagement range, and not walking through enemies? */
  function legal(ctx, u, from, p) {
    const { board } = ctx.st;
    if (p.x < u.r || p.y < u.r || p.x > board.w - u.r || p.y > board.h - u.r) return false;
    if (ctx.foes.some(v => SimGeo.dist(p, v.pos) - u.r - v.r < SimGeo.ENGAGEMENT + 0.05)) return false;
    return u.fly || SimGeo.pathClear(from, p, ctx.foes);
  }

  /** Spots to consider for u: [{ p, adv }]. */
  function spots(ctx, u, from, move, canAdvance) {
    const { board } = ctx.st;
    const out = [{ p: from, adv: false, stay: true }];
    const add = (to, stop, adv) => {
      const p = SimGeo.clamp(board, SimGeo.toward(from, to, move + (adv ? 3.5 : 0), stop), u.r);
      // Step back along the path until it's a legal place to stand.
      for (let t = 1; t > 0.15; t -= 0.2) {
        const q = { x: from.x + (p.x - from.x) * t, y: from.y + (p.y - from.y) * t };
        if (legal(ctx, u, from, q)) return void out.push({ p: q, adv });
      }
    };
    for (const o of board.objectives || []) {
      add(o, 0.5, false);
      if (canAdvance && SimGeo.dist(from, o) > move + 1) add(o, 0.5, true);
    }
    const range = ctx.range(u);
    for (const v of ctx.foes) {
      add(v.pos, u.r + v.r + SimGeo.ENGAGEMENT + 0.1, false);
      if (canAdvance && u.actsAfterAdvance) add(v.pos, u.r + v.r + SimGeo.ENGAGEMENT + 0.1, true);
      if (range > 3) add(v.pos, u.r + v.r + range - 0.5, false);
    }
    for (let k = 0; k < 8; k++) {
      const a = (k * Math.PI) / 4;
      add({ x: from.x + Math.cos(a) * 99, y: from.y + Math.sin(a) * 99 }, 0, false);
    }
    // Drop near-duplicates: many targets lead to the same spot.
    const seen = new Set();
    return out.filter(c => {
      const key = `${Math.round(c.p.x)},${Math.round(c.p.y)},${c.adv}`;
      return !seen.has(key) && seen.add(key);
    });
  }

  /** Best shooting value for u from p: damage to the most valuable target it would see. */
  function shootValue(ctx, u, p) {
    const range = ctx.range(u);
    if (!range) return 0;
    const at = { pos: p, r: u.r, side: u.side };
    let best = 0;
    for (const v of ctx.foes) {
      const d = Math.max(0, SimGeo.dist(p, v.pos) - u.r - v.r);
      if (d > range || (v.loneOperative && d > 12)) continue;
      const worth = ctx.worth(v) * SimEval.share(ctx.ranged(u, v, d, false), ctx.left(v));
      if (worth > best && SimGeo.canSee(ctx.st.board, at, v)) best = worth;
    }
    return best;
  }

  /** What being at p sets up in later turns against enemies worth charging. */
  function huntValue(ctx, u, p) {
    let hit = 0;
    for (const v of ctx.foes) {
      const m = ctx.melee(u, v);
      if (m < 0.5) continue;
      const back = ctx.value(u) * SimEval.share(ctx.melee(v, u), ctx.left(u)) * 0.5;
      const net = ctx.worth(v) * SimEval.share(m, ctx.left(v)) - back;
      if (net <= 0) continue;
      const turns = Math.max(0, SimGeo.dist(p, v.pos) - u.r - v.r - 7) / Math.max(3, u.move);
      hit = Math.max(hit, net * ctx.w.pace ** turns);
    }
    return hit;
  }

  /** What being at c sets up for later turns: objectives not yet covered, and enemies worth charging. */
  function futureValue(ctx, u, c, claims) {
    const p = c.p;
    const { st, w } = ctx;
    const roles = SimAreas.of(st.board).roles;
    const left = Math.max(0, st.cfg.rounds - st.round);
    if (!left) return 0;
    let obj = 0;
    if (SimMission.oc(u) > 0)
      (st.board.objectives || []).forEach((o, i) => {
        // Objectives still to take count in full. One we cover is only worth backing up when the enemy can get there
        // with more Objective Control than we have on it.
        const ours = claims.reduce((n, c) => n + (c.i === i ? SimMission.oc(c.u) : 0), 0);
        const need = ours ? (ours >= ctx.pressure(i) ? 0.1 : w.backup) : 1;
        const base =
          (roles[i].role === 'home' && roles[i].side !== ctx.side ? 3 : 4) * Math.min(1, left / 3 + 0.34);
        const turns = Math.max(0, SimGeo.dist(p, o) - u.r - st.cfg.controlRange) / Math.max(3, u.move);
        obj = Math.max(obj, ctx.w.objective * base * need * w.pace ** turns);
      });
    return ctx.w.future * (obj + 0.6 * c.hunt);
  }

  /** The objective a unit at p is covering, or -1. */
  const claimAt = (st, u, p) =>
    (st.board.objectives || []).findIndex(o => SimGeo.dist(p, o) - u.r <= st.cfg.controlRange);

  /** Value of ending this move at spot c, given where everyone else is (u.pos is put back afterwards). */
  function spotValue(ctx, u, c, acts, claims) {
    const { st, w } = ctx;
    const was = u.pos;
    u.pos = c.p;
    // These don't depend on what friends do: worked out once per spot.
    if (c.guns === undefined) {
      c.guns = SimEval.gunDanger(ctx, u, c.p);
      c.shots = acts.shoot(c) ? shootValue(ctx, u, c.p) : 0;
      c.hunt = huntValue(ctx, u, c.p);
    }
    const risk = SimEval.danger(ctx, u, c.p, null, c.guns);
    // Points from a spot only last if the unit survives there.
    let value =
      w.objective * SimEval.mission(ctx) -
      w.danger * risk * (ctx.value(u) + (claimAt(st, u, c.p) >= 0 ? 1.5 : 0));
    value += c.shots + futureValue(ctx, u, c, claims);
    // Armies that boost each other stay close (e.g. Empowered within 6").
    const fx = u.armyFx && u.armyFx.pairing;
    if (fx) {
      const kw = x => [...x.kw].some(k => k.toLowerCase() === fx.keyword.toLowerCase());
      if (ctx.mine.some(f => f !== u && kw(f) !== kw(u) && SimGeo.gap(u, f) <= fx.range))
        value += 0.12 * ctx.value(u);
    }
    if (ctx.mine.some(f => f !== u && SimGeo.dist(f.pos, c.p) < (f.r + u.r) * 0.6)) value -= 1; // don't stack up
    u.pos = was;
    return value;
  }

  /** Movement orders for a side: { unitId: { to, advance, exact, fallBack?, job } }. */
  function planMovement(st, side) {
    const ctx = context(st, side);
    const orders = {};
    if (!ctx.foes.length) return SimAI.planMovement(st, side);
    const start = new Map(ctx.mine.map(u => [u.id, u.pos]));

    // 1. Strikes, best first. A unit's charge distance is what's left after its move.
    let free = ctx.mine.filter(u => !engagedFoes(ctx, u).length);
    const reach = u => u.move + (u.actsAfterAdvance ? 3 : 0);
    const gapAfter = (u, v) => Math.max(SimGeo.ENGAGEMENT + 0.1, SimGeo.gap(u, v) - reach(u));
    const open = (u, v) =>
      u.fly ||
      SimGeo.pathClear(
        u.pos,
        v.pos,
        ctx.foes.filter(x => x !== v),
      );
    const struck = new Set();
    for (let k = 0; k < 4 && free.length; k++) {
      const s = bestStrike(ctx, free, gapAfter, (u, v) => !struck.has(v.id) && open(u, v));
      if (!s) break;
      struck.add(s.v.id);
      for (const { u } of s.group) {
        const keep = u.r + s.v.r + SimGeo.ENGAGEMENT + 0.1;
        const adv = u.actsAfterAdvance && SimGeo.gap(u, s.v) > u.move + 4;
        const p = SimGeo.toward(u.pos, s.v.pos, u.move + (adv ? 3.5 : 0), keep);
        orders[u.id] = {
          to: s.v.pos,
          advance: adv,
          stopGap: SimGeo.ENGAGEMENT + 0.1,
          job: 'strike',
          target: s.v.id,
        };
        u.pos = p; // the others plan around where it's going
      }
      free = free.filter(u => !orders[u.id]);
    }

    // 2. Jobs for the rest, cheapest units first so they take the standing-around jobs.
    const rest = ctx.mine.filter(u => !orders[u.id]).sort((x, y) => x.pts - y.pts);
    const chosen = new Map(),
      options = new Map();
    for (let pass = 0; pass < 2; pass++)
      for (const u of rest) {
        const from = start.get(u.id);
        u.pos = from;
        const locked = engagedFoes(ctx, u);
        const claims = ctx.mine
          .filter(f => f !== u)
          .map(f => ({ u: f, i: claimAt(st, f, f.pos) }))
          .filter(c => c.i >= 0);
        const acts = {
          // Shooting after this move: not when it Advances or Falls Back, unless a rule allows it.
          shoot: c =>
            locked.length
              ? c.stay
                ? false
                : u.actsAfterAdvance || u.actsAfterFallBack
              : !c.adv || u.actsAfterAdvance,
        };
        let best = null;
        if (pass) chosen.set(u.id, { value: chosen.get(u.id).value });
        if (!options.has(u.id)) options.set(u.id, spots(ctx, u, from, u.move, !locked.length));
        for (const c of options.get(u.id)) {
          if (pass && c.value < chosen.get(u.id).value - 2.5) continue; // far behind the first time: not worth another look
          let value = spotValue(ctx, u, c, acts, claims);
          if (locked.length && c.stay) {
            // Staying in the fight: what it does to them, against what they do to it.
            const v = locked.reduce((a, b) =>
              ctx.melee(u, a) / ctx.left(a) >= ctx.melee(u, b) / ctx.left(b) ? a : b,
            );
            value += ctx.worth(v) * SimEval.share(ctx.melee(u, v), ctx.left(v));
          } else if (locked.length) value -= 0.3; // Falling Back gives up the fight
          c.value = value;
          if (!best || value > best.value) best = c;
        }
        chosen.set(u.id, best);
        u.pos = best.p;
      }
    for (const u of rest) {
      const c = chosen.get(u.id);
      if (c.stay) continue;
      const i = claimAt(st, u, c.p);
      orders[u.id] = {
        to: c.p,
        advance: c.adv,
        exact: true,
        fallBack: engagedFoes({ foes: ctx.foes }, { ...u, pos: start.get(u.id) }).length > 0,
        job: i >= 0 ? 'objective' : 'position',
        objective: i,
      };
    }
    ctx.mine.forEach(u => (u.pos = start.get(u.id)));
    return orders;
  }

  /** The plan in words, for replays: who strikes what together, and who goes for which objective. */
  function describe(st, side, orders) {
    const name = id => (st.units.find(u => u.id === id) || {}).name;
    const strikes = {},
      objs = {};
    for (const [id, o] of Object.entries(orders)) {
      if (o.job === 'strike') (strikes[o.target] = strikes[o.target] || []).push(name(id));
      if (o.job === 'objective') (objs[o.objective] = objs[o.objective] || []).push(name(id));
    }
    const parts = [
      ...Object.entries(strikes).map(
        ([v, us]) => `${us.join(' and ')} strike${us.length > 1 ? '' : 's'} ${name(v)}`,
      ),
      ...Object.entries(objs).map(
        ([i, us]) => `${us.join(' and ')} to ${st.board.objectives[i].name || `objective ${+i + 1}`}`,
      ),
    ];
    return parts.length ? `${st.names[side]} plan: ${parts.join('; ')}` : '';
  }

  // ---------- shooting, charging, fighting ----------

  /** The target whose loss is worth most for this unit's shots, or null. */
  function shootingTarget(st, u) {
    const ctx = SimEval.build(st, u.side, styleOf(st, u.side));
    const range = ctx.range(u);
    let best = null,
      bestV = 0;
    for (const v of ctx.foes) {
      const d = SimGeo.gap(u, v);
      if (d > range || (v.loneOperative && d > 12) || !SimEffects.mayPick(st, u, v)) continue;
      const indirect = SimAI.weaponGroups(u, 'ranged').some(
        g => g.weapon.flags.indirect && d <= g.weapon.range,
      );
      if (!indirect && !SimGeo.canSee(st.board, u, v)) continue;
      const dmg = ctx.ranged(u, v, d, SimGeo.hasCover(st.board, u, v));
      const value = ctx.worth(v) * SimEval.share(dmg, ctx.left(v)) + dmg * 0.02;
      if (value > bestV) {
        bestV = value;
        best = v;
      }
    }
    return best;
  }

  /**
   * The next charge of the phase, or null when none is worth it: { u, v }. Worked out again after every roll, so
   * the rest of a group only follows when it still pays off. `tried` holds units that already declared a charge.
   */
  function nextCharge(st, side, tried) {
    const ctx = context(st, side);
    const units = ctx.mine.filter(u => !tried.has(u.id) && !engagedFoes(ctx, u).length && mayCharge(u));
    const s = bestStrike(
      ctx,
      units,
      (u, v) => SimGeo.gap(u, v),
      (u, v) => canReach(ctx, u, v) && SimEffects.mayPick(st, u, v),
    );
    if (!s) return null;
    // The riskiest charge goes first: if it fails, the others can still hold back.
    const lead = s.group.reduce((a, b) => (b.odds < a.odds ? b : a));
    return { u: lead.u, v: s.v };
  }
  const mayCharge = u =>
    (!u.advanced || u.actsAfterAdvance) && (!u.fellBack || u.actsAfterAdvance || u.actsAfterFallBack);
  const canReach = (ctx, u, v) =>
    SimGeo.gap(u, v) <= 12 &&
    (u.fly ||
      SimGeo.pathClear(
        u.pos,
        v.pos,
        ctx.foes.filter(x => x !== v),
      ));

  /** A charge target for one unit among those a stratagem allows (SimEffects.chargeStrat, afterKill). */
  function chargeTarget(st, u, allow) {
    const ctx = context(st, u.side);
    if (engagedFoes(ctx, u).length) return null;
    const s = bestStrike(
      ctx,
      [u],
      (x, v) => SimGeo.gap(x, v),
      (x, v) => canReach(ctx, x, v) && (!allow || allow(v)),
    );
    return s && s.v;
  }

  /** Which engaged enemy to fight: the one whose loss is worth most. */
  function fightTarget(st, u, foes) {
    const ctx = SimEval.build(st, u.side, styleOf(st, u.side));
    const value = v => ctx.worth(v) * SimEval.share(ctx.melee(u, v), ctx.left(v)) + ctx.melee(u, v) * 0.02;
    return foes.reduce((a, b) => (value(b) > value(a) ? b : a));
  }

  /** Which unit fights next: the most damage done now, and the most saved by striking before being struck. */
  function fightNext(st, units) {
    if (units.length < 2) return units[0] || null;
    const ctx = SimEval.build(st, units[0].side, styleOf(st, units[0].side));
    const gain = u => {
      const foes = engagedFoes(ctx, u);
      const hit = Math.max(0, ...foes.map(v => ctx.worth(v) * SimEval.share(ctx.melee(u, v), ctx.left(v))));
      const coming = foes.filter(v => !v.fought).reduce((n, v) => n + ctx.melee(v, u), 0);
      return hit + ctx.value(u) * SimEval.share(coming, ctx.left(u)) * 0.8;
    };
    return units.reduce((a, b) => (gain(b) > gain(a) ? b : a));
  }

  // ---------- before the battle ----------

  /** How good a deployment spot is: out of sight, spread out, near an objective; fighters nearer the front. */
  function deployScore(st, u, p) {
    const A = SimAreas.of(st.board);
    const foeZone = (st.board.zones || {})[u.side === 'a' ? 'b' : 'a'];
    const at = { pos: p, r: u.r };
    let seen = 0;
    if (foeZone) {
      // Look from up to three corners of their zone and its middle.
      const eyes = foeZone
        .slice(0, 3)
        .concat([
          [
            foeZone.reduce((n, q) => n + q[0], 0) / foeZone.length,
            foeZone.reduce((n, q) => n + q[1], 0) / foeZone.length,
          ],
        ]);
      seen =
        eyes.filter(([x, y]) =>
          SimGeo.canSee(
            st.board,
            { pos: { x: x * 0.8 + A.centre.x * 0.2, y: y * 0.8 + A.centre.y * 0.2 }, r: 1 },
            at,
          ),
        ).length / eyes.length;
    }
    const friends = st.units.filter(v => v !== u && v.placed && v.side === u.side);
    const crowd = friends.length ? Math.min(...friends.map(v => SimGeo.dist(p, v.pos) - v.r - u.r)) : 9;
    const objs = (st.board.objectives || []).map(o => SimGeo.dist(p, o));
    const front = SimGeo.dist(p, A.centre);
    const fighter = SimAI.isMelee(st, u) || SimAI.maxRange(u) <= 12;
    return (
      Math.min(0, crowd) * 3 +
      Math.min(1, crowd) -
      seen * (2 + u.pts / 100) -
      (fighter ? front * 0.12 : Math.min(...objs, 99) * 0.1)
    );
  }

  /** Where a unit with Scouts goes before round 1: like a normal move, but it ends more than 8" from enemies. */
  function scoutMove(st, u) {
    const ctx = context(st, u.side);
    if (!ctx.foes.length) return null;
    const from = { ...u.pos };
    const claims = ctx.mine
      .filter(f => f !== u)
      .map(f => ({ u: f, i: claimAt(st, f, f.pos) }))
      .filter(c => c.i >= 0);
    let best = null;
    for (const c of spots(ctx, u, from, u.scouts, false)) {
      if (!c.stay && ctx.foes.some(v => SimGeo.dist(c.p, v.pos) - u.r - v.r <= 8)) continue;
      const value = spotValue(ctx, u, c, { shoot: () => false }, claims);
      if (!best || value > best.value + 0.05) best = { ...c, value };
    }
    u.pos = from;
    return best && !best.stay ? best.p : null;
  }

  const api = {
    STYLES,
    planMovement,
    describe,
    shootingTarget,
    nextCharge,
    chargeTarget,
    fightTarget,
    fightNext,
    deployScore,
    scoutMove,
  };
  if (node) module.exports = api;
  else root.SimPlanner = api;
})(this);
