/**
 * What a position is worth, in victory points (VP): the planner's sense of judgement.
 *
 * Everything is measured in VP so it can be added up: mission points a position would score, the value of damage
 * done, and the value put at risk. A unit's points count as VP through `weights.points`.
 *
 *   const ctx = SimEval.build(st, side, weights)   snapshot for one decision: both armies, damage estimates (cached)
 *   ctx.worth(v)            what destroying enemy v is worth: its points, plus mission VP for the kill
 *   ctx.melee(u, v) / ctx.ranged(u, v, distance, cover)     expected wounds
 *   SimEval.share(dmg, wounds)      how much of a unit's value that damage takes (finishing it counts extra)
 *   SimEval.mission(ctx)            our expected mission VP minus part of theirs, from where units stand
 *   SimEval.danger(ctx, u, pos, ignore)   share of u likely lost in the enemy's next turn at that spot (0–1)
 *   SimEval.chargeOdds(u, gap)      chance to make a charge over that distance
 *   SimEval.trade(ctx, group, v)    net VP when a group charges v together
 *
 * Nothing here changes the game. Shared by browser, worker and Node (global `SimEval`).
 */
(function (root) {
  'use strict';

  const node = typeof module === 'object' && module.exports;
  const SimGeo = node ? require('./geometry.js') : root.SimGeo;
  const SimMission = node ? require('./mission.js') : root.SimMission;
  const SimMissions = node ? require('./missions.js') : root.SimMissions;
  const SimEffects = node ? require('./effects.js') : root.SimEffects;
  const SimAbilities = node ? require('./abilities.js') : root.SimAbilities;
  const SimAI = node ? require('./ai.js') : root.SimAI;

  const other = s => (s === 'a' ? 'b' : 'a');
  const wounds = u => u.models.reduce((n, m) => n + Math.max(0, m.w), 0);

  /** Damage as a share of a unit's value: hurting it helps, finishing it is what really counts. */
  function share(dmg, left) {
    const x = Math.min(1, dmg / Math.max(1, left));
    return 0.5 * x + 0.5 * x * x * x;
  }

  function build(st, side, weights) {
    const alive = st.units.filter(SimAI.active);
    const ctx = {
      st,
      side,
      w: weights,
      mine: alive.filter(u => u.side === side),
      foes: alive.filter(u => u.side !== side),
      obj: st.obj.slice(), // who held what when the decision started
    };
    // Estimates repeat a lot within one decision: remember them.
    const memo = new Map();
    const cached = (key, fn) => {
      let x = memo.get(key);
      if (x === undefined) memo.set(key, (x = fn()));
      return x;
    };
    ctx.left = u => cached(`w${u.id}`, () => wounds(u));
    ctx.value = u => cached(`v${u.id}`, () => Math.max(20, u.pts) * weights.points);
    ctx.worth = v =>
      cached(
        `k${v.id}`,
        () => ctx.value(v) + (st.ms ? SimMissions.killWorth(st, side, v) : st.cfg.perKill) * weights.kills,
      );
    ctx.melee = (u, v) =>
      cached(`m${u.id}>${v.id}`, () => {
        const mods = { ...SimEffects.baseMods(st, u, v, 'fight'), charged: true };
        return SimAI.power(st, u, v, 'melee', { mods }) + SimAbilities.chargeMortals(u);
      });
    // Ranged damage depends on distance only through range bands: full range and half range.
    ctx.ranged = (u, v, distance, cover) => {
      const band = Math.ceil(Math.max(1, distance) / 6);
      return cached(`r${u.id}>${v.id}@${band}${cover ? 'c' : ''}`, () =>
        SimAI.power(st, u, v, 'ranged', {
          distance: band * 6,
          cover,
          mods: SimEffects.baseMods(st, u, v, 'shooting'),
        }),
      );
    };
    ctx.range = u => cached(`g${u.id}`, () => SimAI.maxRange(u));
    // An enemy attacks one target, most likely the one worth most to it. `appeal` is how much it would like to hit a
    // unit; `rivals` adds up our other units it could reach instead.
    ctx.appeal = (v, f, type) =>
      cached(
        `a${v.id}>${f.id}${type}`,
        () => ctx.value(f) * share(type === 'm' ? ctx.melee(v, f) : ctx.ranged(v, f, 12, false), ctx.left(f)),
      );
    ctx.rivals = (v, u, type) =>
      cached(`b${v.id}>${u.id}${type}`, () => {
        const reach = type === 'm' ? v.move + 9 : ctx.range(v) + v.move;
        return ctx.mine.reduce(
          (n, f) => n + (f !== u && SimGeo.gap(v, f) <= reach ? ctx.appeal(v, f, type) : 0),
          0,
        );
      });
    /** How likely v is to go for u rather than someone else. */
    ctx.focus = (v, u, type) => {
      const a = ctx.appeal(v, u, type);
      return a > 0 ? a / (a + ctx.rivals(v, u, type)) : 0;
    };
    return ctx;
  }

  /** Chance of making a charge when the units are `gap` inches apart, with the unit's bonus and re-roll. */
  function chargeOdds(u, gap) {
    const help = SimAbilities.chargeHelp(u);
    const p = SimAI.p2d6(Math.ceil(gap - SimGeo.ENGAGEMENT - help.bonus));
    return help.reroll ? 1 - (1 - p) ** 2 : p;
  }

  /** Mission VP from the current positions: ours, minus `weights.deny` of theirs. */
  function mission(ctx) {
    const { st, side, w } = ctx;
    const before = st.obj;
    st.obj = SimMission.control(st.board, st.units, ctx.obj, st.cfg, st.secured);
    const of = s =>
      st.ms ? SimMissions.estimate(st, s) : st.obj.filter(o => o === s).length * st.cfg.perObjective;
    const vp = of(side) - w.deny * of(other(side));
    st.obj = before;
    return vp;
  }

  /**
   * How much of u the enemy could take next turn if it stood at `pos`: chargers that can reach it (friends in the
   * way help), and guns that can see it or move to see it, each weighed by how likely it is to pick this unit.
   */
  function danger(ctx, u, pos, ignore = null, guns = gunDanger(ctx, u, pos, ignore)) {
    let dmg = guns;
    for (const v of ctx.foes) {
      if (v === ignore) continue;
      const gap = Math.max(0, SimGeo.dist(pos, v.pos) - u.r - v.r);
      const reach = v.move + (v.actsAfterAdvance ? 3 : 0);
      if (gap <= reach + 12) {
        const m = ctx.melee(v, u);
        if (m > 0.2) {
          let p = chargeOdds(v, Math.max(SimGeo.ENGAGEMENT, gap - reach));
          if (
            p > 0.05 &&
            !v.fly &&
            !SimGeo.pathClear(
              v.pos,
              pos,
              ctx.mine.filter(f => f !== u),
            )
          )
            p *= 0.35;
          dmg += p * m * ctx.focus(v, u, 'm');
        }
      }
    }
    return share(dmg, ctx.left(u));
  }

  /** The shooting half of danger: expected wounds. It doesn't depend on friends, so a spot's value can be kept. */
  function gunDanger(ctx, u, pos, ignore = null) {
    const { st } = ctx;
    const at = { pos, r: u.r };
    let dmg = 0;
    for (const v of ctx.foes) {
      if (v === ignore) continue;
      const gap = Math.max(0, SimGeo.dist(pos, v.pos) - u.r - v.r);
      const range = ctx.range(v);
      if (range && gap <= range + v.move && !(u.loneOperative && gap > 12 + v.move)) {
        const hit = ctx.ranged(v, u, Math.max(1, Math.min(range, gap)), false);
        if (hit > 0.1) dmg += (SimGeo.canSee(st.board, v, at) ? 0.9 : 0.35) * hit * ctx.focus(v, u, 'r');
      }
    }
    return dmg;
  }

  /**
   * Net VP when `group` ([{ u, odds }]) charges v together: damage done, minus what v hits back with if it lives,
   * minus the extra danger of standing there afterwards. Units already fighting v count as `engaged` damage.
   */
  function trade(ctx, group, v, engaged = 0) {
    const left = ctx.left(v);
    const dmg = group.reduce((n, { u, odds }) => n + odds * ctx.melee(u, v), engaged);
    const before = share(engaged, left);
    let net = ctx.worth(v) * (share(dmg, left) - before);
    const standing = v.fightsFirst ? 1 : 1 - Math.min(1, dmg / Math.max(1, left)) ** 2;
    // v strikes back at one of them: count the one it hurts most.
    net -=
      standing *
      Math.max(0, ...group.map(({ u, odds }) => odds * ctx.value(u) * share(ctx.melee(v, u), ctx.left(u))));
    for (const { u, odds } of group) {
      const there = danger(ctx, u, v.pos, v),
        here = ctx.here(u);
      net -= ctx.w.danger * odds * ctx.value(u) * (there - here); // charging can also be the safer choice
    }
    // Clearing an objective opens it up.
    const onObj = (ctx.st.board.objectives || []).some(
      o => SimGeo.dist(v.pos, o) - v.r <= ctx.st.cfg.controlRange,
    );
    if (onObj) net += ctx.w.objective * 2 * (share(dmg, left) - before);
    return net;
  }

  const api = { build, share, mission, danger, gunDanger, trade, chargeOdds, wounds };
  if (node) module.exports = api;
  else root.SimEval = api;
})(this);
