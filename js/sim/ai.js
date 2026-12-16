/**
 * The simple opponent: decides unit by unit. Kept as the yardstick for js/sim/planner.js (`brain: 'simple'`), and
 * home of what both share: weapon groups, expected damage, engagement.
 *
 * Deliberately simple and readable heuristics, the same for both sides:
 *  - a few cheap units are sent to hold objectives (how many depends on the style);
 *  - melee units close in on the nearest enemy and charge when the odds are decent;
 *  - shooters stay put when they have a target (Heavy bonus) or walk into range;
 *  - targets are picked by expected damage, weighted toward finishing valuable units.
 *
 * Styles: "balanced" (default), "aggressive" (fewer holders, charges more), "objectives".
 * Shared by browser, worker and Node (global `SimAI`).
 */
(function (root) {
  'use strict';

  const node = typeof module === 'object' && module.exports;
  const SimGeo = node ? require('./geometry.js') : root.SimGeo;
  const SimCombat = node ? require('./combat.js') : root.SimCombat;
  const SimMission = node ? require('./mission.js') : root.SimMission;
  const SimEffects = node ? require('./effects.js') : root.SimEffects;

  const STYLES = {
    balanced: { holders: 3, chargeOdds: 0.35 },
    aggressive: { holders: 1, chargeOdds: 0.25 },
    objectives: { holders: 5, chargeOdds: 0.5 },
  };

  const active = u => !u.reserve && !SimCombat.isDead(u);
  const enemiesOf = (st, u) => st.units.filter(v => v.side !== u.side && active(v));
  const engaged = (st, u) => enemiesOf(st, u).some(v => SimGeo.gap(u, v) <= SimGeo.ENGAGEMENT);

  /** Rough punch of a weapon profile, for picking between profiles (attacks × strength × damage). */
  const punch = w => (typeof w.A === 'number' ? w.A : 3.5) * (w.S || 4) * (+w.D || 2) * (1 - (w.AP || 0) / 4);

  /** Weapons of living models grouped by name: [{ weapon, count }]. */
  function weaponGroups(u, type) {
    const g = new Map();
    for (const m of u.models) {
      if (m.w <= 0) continue;
      const strongest = list => list.reduce((a, b) => (punch(a) >= punch(b) ? a : b));
      // A weapon with several profiles (strike/sweep, standard/supercharge) fires one of them.
      const byGroup = new Map();
      for (const w of m.weapons.filter(x => x.type === type)) {
        const k = w.group || w.name;
        byGroup.set(k, byGroup.has(k) ? strongest([byGroup.get(k), w]) : w);
      }
      const ws = [...byGroup.values()];
      // In melee each model fights with its strongest weapon plus any [Extra Attacks]; ranged weapons all fire.
      const main = ws.filter(w => !w.flags.extra);
      const use = type === 'melee' && main.length > 1 ? [strongest(main), ...ws.filter(w => w.flags.extra)] : ws;
      for (const w of use) {
        const e = g.get(w.name) || { weapon: w, count: 0 };
        e.count++;
        g.set(w.name, e);
      }
    }
    return [...g.values()];
  }

  /** Expected damage of a unit's ranged or melee weapons against a target. */
  function power(st, u, v, type, ctx = {}) {
    return weaponGroups(u, type).reduce(
      (n, { weapon, count }) =>
        n +
        (type === 'ranged' && ctx.distance !== undefined && ctx.distance > weapon.range
          ? 0
          : SimCombat.expected(weapon, count, v, ctx)),
      0,
    );
  }

  const maxRange = u => Math.max(0, ...weaponGroups(u, 'ranged').map(g => g.weapon.range));
  const isMelee = (st, u) => {
    const foe = enemiesOf(st, u)[0];
    return foe ? power(st, u, foe, 'melee') > power(st, u, foe, 'ranged') : false;
  };
  const wounds = v => v.models.reduce((n, m) => n + Math.max(0, m.w), 0);

  /** Value of shooting v: expected damage as a share of what's left, times its points. */
  function targetValue(st, u, v, type) {
    const ctx = {
      distance: SimGeo.gap(u, v),
      stationary: !u.moved,
      cover: type === 'ranged' && SimGeo.hasCover(st.board, u, v),
    };
    const dmg = power(st, u, v, type, ctx);
    return (Math.min(dmg, wounds(v)) / Math.max(1, wounds(v))) * (v.pts || 50) + dmg * 0.1;
  }

  /** Best visible target in range for u's ranged weapons, or null. */
  function shootingTarget(st, u) {
    let best = null,
      bestV = 0;
    for (const v of enemiesOf(st, u)) {
      const d = SimGeo.gap(u, v);
      if (d > maxRange(u)) continue;
      if (!SimEffects.mayPick(st, u, v)) continue;
      if (v.loneOperative && d > 12) continue; // Lone Operative: only shot at from within 12"
      const indirect = weaponGroups(u, 'ranged').some(g => g.weapon.flags.indirect && d <= g.weapon.range);
      if (!indirect && !SimGeo.canSee(st.board, u, v)) continue;
      const val = targetValue(st, u, v, 'ranged');
      if (val > bestV) {
        bestV = val;
        best = v;
      }
    }
    return best;
  }

  /** Chance that 2D6 rolls at least n. */
  function p2d6(n) {
    if (n <= 2) return 1;
    if (n > 12) return 0;
    let ok = 0;
    for (let a = 1; a <= 6; a++) for (let b = 1; b <= 6; b++) if (a + b >= n) ok++;
    return ok / 36;
  }

  /**
   * The enemy u should charge, or null. Units that Advanced can't charge unless an army rule lets them
   * (u.actsAfterAdvance) or `allow`, a filter on targets, is given: a stratagem is letting it charge.
   */
  function chargeTarget(st, u, allow) {
    if ((u.advanced && !u.actsAfterAdvance && !allow) || engaged(st, u)) return null;
    const foesOf = enemiesOf(st, u);
    const style = STYLES[st.style[u.side]] || STYLES.balanced;
    let best = null,
      bestV = 0;
    for (const v of enemiesOf(st, u)) {
      const d = SimGeo.gap(u, v);
      if (!u.fly && !SimGeo.pathClear(u.pos, v.pos, foesOf.filter(x => x !== v))) continue;
      if (d > 12 || (allow ? !allow(v) : !SimEffects.mayPick(st, u, v))) continue;
      const odds = p2d6(Math.ceil(d - 1));
      const melee = power(st, u, v, 'melee');
      const onObjective = (st.board.objectives || []).some(o => SimGeo.dist(v.pos, o) - v.r <= 3);
      const want = isMelee(st, u) ? style.chargeOdds : style.chargeOdds + 0.25;
      if (odds < want || melee <= 0.5) continue;
      const val = odds * (melee + (onObjective ? 3 : 0));
      if (val > bestV) {
        bestV = val;
        best = v;
      }
    }
    return best;
  }

  /**
   * Movement orders for one side: { unitId: { to: {x, y}, advance: bool } }.
   * Engine applies them, keeps units on the board and out of engagement range.
   */
  function planMovement(st, side) {
    const style = STYLES[st.style[side]] || STYLES.balanced;
    const mine = st.units.filter(u => u.side === side && active(u) && !engaged(st, u));
    const orders = {};
    const objectives = (st.board.objectives || []).map((o, i) => ({ ...o, i }));
    const home = st.board.zones && st.board.zones[side];
    const centre = home
      ? {
          x: home.reduce((n, p) => n + p[0], 0) / home.length,
          y: home.reduce((n, p) => n + p[1], 0) / home.length,
        }
      : { x: st.board.w / 2, y: st.board.h / 2 };

    // 1. Holders: cheapest units with Objective Control take the objectives nearest to home first.
    const holders = mine.filter(u => SimMission.oc(u) > 0 && !isMelee(st, u)).sort((x, y) => x.pts - y.pts);
    const assigned = new Set();
    const byNear = objectives.slice().sort((x, y) => SimGeo.dist(x, centre) - SimGeo.dist(y, centre));
    for (const o of byNear.slice(0, Math.min(style.holders, objectives.length))) {
      const free = holders.filter(u => !assigned.has(u.id));
      if (!free.length) break;
      const u = free.reduce((a, b) => (SimGeo.dist(a.pos, o) <= SimGeo.dist(b.pos, o) ? a : b));
      assigned.add(u.id);
      orders[u.id] = { to: { x: o.x, y: o.y }, advance: SimGeo.dist(u.pos, o) > u.move + 3, hold: true };
    }

    // 2. Everyone else: melee units close in; shooters get into range of their best target.
    for (const u of mine) {
      if (assigned.has(u.id)) continue;
      const foes = enemiesOf(st, u);
      if (!foes.length) continue;
      if (isMelee(st, u)) {
        const v = foes.reduce((a, b) => (SimGeo.gap(u, a) <= SimGeo.gap(u, b) ? a : b));
        const d = SimGeo.gap(u, v);
        // Advancing normally gives up the charge, so only from far away; with the right rule it's free speed.
        orders[u.id] = {
          to: v.pos,
          advance: d > u.move + (u.actsAfterAdvance ? 4 : 8),
          stopGap: SimGeo.ENGAGEMENT + 0.1,
        };
      } else {
        const range = maxRange(u);
        const t = shootingTarget(st, u);
        if (t) {
          orders[u.id] = { to: u.pos, advance: false };
          continue;
        } // stay still and shoot
        const v = foes.reduce((a, b) => (SimGeo.gap(u, a) <= SimGeo.gap(u, b) ? a : b));
        const short = SimGeo.gap(u, v) > u.move + range; // an Advance is free when it can still shoot
        orders[u.id] = {
          to: v.pos,
          advance: !!u.actsAfterAdvance && short,
          stopGap: Math.max(SimGeo.ENGAGEMENT + 0.1, range - 1),
        };
      }
    }
    return orders;
  }

  const api = {
    STYLES,
    planMovement,
    shootingTarget,
    chargeTarget,
    maxRange,
    isMelee,
    weaponGroups,
    power,
    p2d6,
    engaged,
    active,
  };
  if (node) module.exports = api;
  else root.SimAI = api;
})(this);
