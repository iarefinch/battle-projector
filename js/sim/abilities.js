/**
 * Datasheet abilities in the simulator.
 *
 * An ability is written up in our own words on its datasheet; the part the simulator plays is a small `sim`
 * description beside the text (docs/simulator.md, "Abilities"):
 *
 *   conditions   whileLeading, leads (keyword of the unit it leads), wargear (carried by the entry)
 *   weapons      { type?, flags }: flags on the model's own weapons (read by js/sim/combat.js)
 *   unitRules    unit rules gained, e.g. ["Scouts 6\""]
 *   aura         { range, keyword?, cover?, apMelee? }: friendly units in range, the bearer included
 *   defence      { hitMelee?, hitRanged?, damage? }: to attacks against the unit
 *   damaged      { upTo, hit }: its own attacks while the model has that many wounds or fewer left
 *   loneNear     { keyword, range }: Lone Operative only with such a friendly unit nearby
 *   actAfterFallBack, charge { bonus?, reroll? }, advance { reroll }
 *   mortals      { when: 'moved' | 'shoot' | 'shot' | 'charged', … }: mortal wounds, see strike()
 *   burst        { A, AP }: once per battle, on the bearer's melee weapons
 *   returns      { on, wounds }: once per battle the model comes back on that roll
 *   returnsPerKill { model, not }: a lost model returns for each enemy model its attacks destroy
 *   ocAfterKill  OC gained after the unit's first melee kill;  marksHit  status put on a unit it shoots
 *
 * Conditions, weapons and unitRules are settled when the army is built (js/sim/datasheets.js).
 * Shared by browser, worker and Node (global `SimAbilities`).
 */
(function (root) {
  'use strict';

  const node = typeof module === 'object' && module.exports;
  const SimRng = node ? require('./rng.js') : root.SimRng;
  const SimGeo = node ? require('./geometry.js') : root.SimGeo;
  const SimCombat = node ? require('./combat.js') : root.SimCombat;

  const norm = s => String(s || '').toLowerCase();
  const hasKw = (u, k) => [...(u.kw || [])].some(x => norm(x) === norm(k));
  const alive = u => !u.reserve && u.models.some(m => m.w > 0);

  /** Modifiers abilities can set on a unit, at rest. */
  const NONE = { inCover: false, defHitMelee: 0, defHitRanged: 0, defDamage: 0, apMelee: 0 };

  /** A unit's abilities of one kind whose bearer is still alive: [[description, ability]]. */
  const having = (u, kind) =>
    (u.abilities || [])
      .filter(
        a =>
          a.sim[kind] !== undefined &&
          u.models.some(m => m.w > 0 && (m.part === undefined || m.part === a.part)),
      )
      .map(a => [a.sim[kind], a]);

  /** Start of a phase: auras, defences and conditions from where units stand now. */
  function refresh(st) {
    for (const u of st.units) {
      if (!u.abilities || !u.abilities.length || !alive(u)) continue;
      const friends = () => st.units.filter(f => f.side === u.side && alive(f));
      for (const [d] of having(u, 'defence')) {
        u.mods.defHitMelee += d.hitMelee || 0;
        u.mods.defHitRanged += d.hitRanged || 0;
        u.mods.defDamage += d.damage || 0;
      }
      for (const [d, a] of having(u, 'damaged')) {
        const m = u.models.find(x => x.w > 0 && (x.part === undefined || x.part === a.part));
        if (m.w <= d.upTo) {
          u.mods.hitMelee += d.hit;
          u.mods.hitRanged += d.hit;
        }
      }
      for (const [d] of having(u, 'aura'))
        for (const f of friends()) {
          if ((d.keyword && !hasKw(f, d.keyword)) || SimGeo.gap(u, f) > d.range) continue;
          if (d.cover) f.mods.inCover = true;
          if (d.apMelee) f.mods.apMelee = Math.min(f.mods.apMelee, d.apMelee);
        }
      for (const [d] of having(u, 'loneNear'))
        u.loneOperative = friends().some(f => f !== u && hasKw(f, d.keyword) && SimGeo.gap(u, f) <= d.range);
      if (having(u, 'actAfterFallBack').length) u.actsAfterFallBack = true;
      for (const [oc] of having(u, 'ocAfterKill')) if (u.madeKill) u.mods.extraOC = oc;
    }
  }

  // ---------- mortal wounds ----------

  /** Put mortal wounds on a unit and report them; returns the wounds lost. */
  function hurt(st, u, v, n, events, name, onKill) {
    if (n <= 0 || SimCombat.isDead(v)) return 0;
    const { lost } = SimCombat.applyDamage(v, n, true, st.rng);
    events.push({ k: 'ability', u: u.id, t: v.id, name, dmg: lost });
    if (SimCombat.isDead(v)) onKill(v, u);
    return lost;
  }

  /**
   * Abilities that cause mortal wounds at a moment of the turn. `ctx.target` is the unit just shot or charged;
   * `ctx.value(v)` ranks targets to pick from; `ctx.onKill(victim, by)` records a destroyed unit.
   *   moved    each enemy in range: a D6, `on`+ (+1 against `bonusVs`) does `damage`
   *   shoot    one visible enemy in range: a D6 read on `table` (`damage` to it, or `self` to its own unit)
   *   shot     the unit it just shot (with `keyword`): `dice` D6, each `on`+ is one
   *   charged  the unit it just charged: a D6 per wound left, each `perWound`+ is one, up to `max`
   */
  function strike(st, u, when, events, ctx) {
    for (const [d, a] of having(u, 'mortals')) {
      if (d.when !== when) continue;
      const foes = st.units.filter(v => v.side !== u.side && alive(v));
      const count = (n, on) => Array.from({ length: n }, () => st.rng.d6()).filter(r => r >= on).length;
      if (when === 'moved') {
        for (const v of foes.filter(x => SimGeo.gap(u, x) <= d.range)) {
          const r = st.rng.d6() + (d.bonusVs && v.status[d.bonusVs] ? 1 : 0);
          if (r >= d.on) hurt(st, u, v, SimRng.roll(d.damage, st.rng), events, a.name, ctx.onKill);
        }
      } else if (when === 'shoot') {
        const seen = foes.filter(x => SimGeo.gap(u, x) <= d.range && SimGeo.canSee(st.board, u, x));
        if (!seen.length) continue;
        const v = seen.reduce((x, y) => (ctx.value(y) > ctx.value(x) ? y : x));
        const r = st.rng.d6();
        const row = d.table.find(x => r <= x.to);
        if (row.self) hurt(st, u, u, SimRng.roll(row.self, st.rng), events, a.name, ctx.onKill);
        else hurt(st, u, v, SimRng.roll(row.damage, st.rng), events, a.name, ctx.onKill);
      } else if (
        ctx.target &&
        !SimCombat.isDead(ctx.target) &&
        (!d.keyword || hasKw(ctx.target, d.keyword))
      ) {
        if (when === 'shot') hurt(st, u, ctx.target, count(d.dice, d.on), events, a.name, ctx.onKill);
        if (when === 'charged') {
          const left = u.models
            .filter(m => m.part === undefined || m.part === a.part)
            .reduce((n, m) => n + Math.max(0, m.w), 0);
          hurt(st, u, ctx.target, Math.min(d.max, count(left, d.perWound)), events, a.name, ctx.onKill);
        }
      }
    }
  }

  /** Average mortal wounds `u` does to `v` when it charges (for the AI). */
  function chargeMortals(u) {
    return having(u, 'mortals')
      .filter(([d]) => d.when === 'charged')
      .reduce(
        (n, [d]) =>
          n + Math.min(d.max, (u.models.reduce((w, m) => w + Math.max(0, m.w), 0) * (7 - d.perWound)) / 6),
        0,
      );
  }

  // ---------- single moments ----------

  /** A charge roll with the unit's bonus, re-rolled once if it falls short and the unit may. */
  function chargeRoll(st, u, need) {
    const ds = having(u, 'charge').map(([d]) => d);
    const bonus = ds.reduce((n, d) => n + (d.bonus || 0), 0);
    const roll = () => st.rng.d6() + st.rng.d6() + bonus;
    const r = roll();
    return r < need && ds.some(d => d.reroll) ? roll() : r;
  }
  const chargeHelp = u => {
    const ds = having(u, 'charge').map(([d]) => d);
    return { bonus: ds.reduce((n, d) => n + (d.bonus || 0), 0), reroll: ds.some(d => d.reroll) };
  };
  /** An Advance roll; a re-roll is used on 1–3. */
  function advanceRoll(st, u) {
    const r = st.rng.d6();
    return r <= 3 && having(u, 'advance').some(([d]) => d.reroll) ? st.rng.d6() : r;
  }

  /** Once per battle: the bearer's melee weapons at their best. Returns the groups to attack with. */
  function burst(st, u, groups, target, events) {
    const [found] = having(u, 'burst');
    if (!found || u.burstUsed) return groups;
    const left = target.models.reduce((n, m) => n + Math.max(0, m.w), 0);
    if (target.pts < 60 || left < 4) return groups; // keep it for something worth it
    u.burstUsed = true;
    const [d, a] = found;
    events.push({ k: 'ability', u: u.id, name: a.name });
    const own = new Set(
      u.models.filter(m => m.w > 0 && m.part === a.part).flatMap(m => m.weapons.map(w => w.name)),
    );
    return groups.map(g =>
      own.has(g.weapon.name) && g.count === 1
        ? {
            ...g,
            weapon: {
              ...g.weapon,
              A: typeof g.weapon.A === 'number' ? g.weapon.A + d.A : `${g.weapon.A}+${d.A}`,
              AP: g.weapon.AP + d.AP,
            },
          }
        : g,
    );
  }

  /** A destroyed unit whose model may come back once per battle. True when it does. */
  function returns(st, u, events) {
    for (const a of u.abilities || []) {
      const d = a.sim.returns;
      if (!d || u.returned) continue;
      u.returned = true;
      if (st.rng.d6() < d.on) return false;
      const m = u.models.find(x => x.part === undefined || x.part === a.part);
      m.w = d.wounds;
      events.push({ k: 'ability', u: u.id, name: `${a.name}: back with ${d.wounds} wounds` });
      return true;
    }
    return false;
  }

  /** After attacking: models return for enemy models destroyed, and the target is marked. */
  function afterAttack(st, u, v, slain, ranged, events) {
    if (slain)
      for (const [d, a] of having(u, 'returnsPerKill')) {
        if ((d.not || []).some(k => hasKw(v, k))) continue;
        const back = u.models.filter(m => m.w <= 0 && m.part === a.part).slice(0, slain);
        back.forEach(m => (m.w = m.profile.W));
        if (back.length) events.push({ k: 'ability', u: u.id, name: `${a.name}: ${back.length} back` });
      }
    if (ranged)
      for (const [status] of having(u, 'marksHit'))
        if (!(v.marks || []).some(m => m.status === status))
          v.marks = [...(v.marks || []), { status, by: u.side }];
  }

  /** Hazardous weapons used: a D6 each, 1–2 hurts the unit (1 mortal wound, 3 for Monsters and Vehicles). */
  function hazard(st, u, weapons, events, onKill) {
    const n = weapons.filter(g => g.weapon.flags.hazardous).reduce((t, g) => t + g.count, 0);
    const each = hasKw(u, 'Monster') || hasKw(u, 'Vehicle') ? 3 : 1;
    let fails = 0;
    for (let i = 0; i < n; i++) if (st.rng.d6() <= 2) fails++;
    hurt(st, u, u, fails * each, events, 'Hazardous', onKill);
  }

  /** Deadly Demise: on a 6, every unit within 6" takes mortal wounds. */
  function demise(st, u, events, onKill) {
    if (!u.demise || st.rng.d6() !== 6) return;
    events.push({ k: 'explode', u: u.id });
    for (const v of st.units.filter(x => x !== u && alive(x) && SimGeo.gap(u, x) <= 6))
      hurt(st, u, v, SimRng.roll(u.demise, st.rng), events, 'Deadly Demise', onKill);
  }

  const api = {
    NONE,
    refresh,
    strike,
    chargeMortals,
    chargeRoll,
    chargeHelp,
    advanceRoll,
    burst,
    returns,
    afterAttack,
    hazard,
    demise,
  };
  if (node) module.exports = api;
  else root.SimAbilities = api;
})(this);
