/**
 * Attack resolution: hit, wound, save, damage, with the common weapon keywords.
 *
 * Works on simulator units from js/sim/datasheets.js (models with profile, current wounds w and
 * weapons, already ordered for casualties). The rules are the core attack sequence, written from
 * scratch in our own words (see docs/simulator.md for what's covered and what isn't).
 *
 * Shared by browser, worker and Node (global `SimCombat`).
 */
(function (root) {
  'use strict';

  const SimRng = typeof module === 'object' && module.exports ? require('./rng.js') : root.SimRng;

  const alive = u => u.models.filter(m => m.w > 0);
  const isDead = u => !u.models.some(m => m.w > 0);

  /** Toughness used for wound rolls: the bodyguard's while any are left, else the first model's (+ modifier, min 1). */
  function toughness(u, mod = 0) {
    const a = alive(u);
    const guard = a.find(m => !m.leader) || a[0];
    return guard ? Math.max(1, guard.profile.T + mod) : 1;
  }

  /** Roll needed to wound for Strength s against Toughness t. */
  function woundTarget(s, t) {
    if (s >= 2 * t) return 2;
    if (s > t) return 3;
    if (s === t) return 4;
    if (s * 2 <= t) return 6;
    return 5;
  }

  /**
   * Best save for a model against an AP, counting invulnerable saves.
   * (11th edition: cover no longer changes the save; it's a hit modifier, see hitModifier.)
   */
  function saveTarget(model, ap, worse = 0) {
    const armour = model.profile.Sv - ap + worse; // AP is negative, e.g. -2 makes 3+ into 5+; `worse` from rules
    const inv = model.profile.inv || 7;
    return Math.max(2, Math.min(armour, inv));
  }

  /** Does the target have the Benefit of Cover against this ranged attack? Stealth always counts. */
  function inCover(weapon, target, ctx) {
    if (weapon.type !== 'ranged' || weapon.flags.ignoresCover) return false;
    return !!(ctx.cover || target.stealth || (ctx.mods && ctx.mods.cover));
  }

  /**
   * Total hit-roll modifier, capped at +1/-1 (11th edition):
   * +1 Heavy if the shooter stayed still, +1 Plunging Fire, -1 Benefit of Cover (or Stealth).
   */
  function hitModifier(weapon, target, ctx) {
    const f = weapon.flags;
    const ranged = weapon.type === 'ranged';
    const mod =
      (f.heavy && ctx.stationary ? 1 : 0) +
      (ranged && ctx.plunging ? 1 : 0) -
      (inCover(weapon, target, ctx) ? 1 : 0) +
      ((ctx.mods && ctx.mods.hit) || 0);
    return Math.max(-1, Math.min(1, mod));
  }

  /**
   * A weapon's flags with [Sustained Hits n] gained from a rule: a weapon that already has Sustained Hits
   * keeps its own and scores critical hits on 5+ instead.
   */
  function withSustained(f, n) {
    if (!n) return f;
    return f.sustained ? { ...f, critHit: Math.min(f.critHit || 6, 5) } : { ...f, sustained: n };
  }

  /**
   * Which dice an attack re-rolls: 'all', 'ones' or ''. From stratagems (mods), Twin-linked, and abilities
   * written on the weapon: rerollVs (hits and wounds against these keywords), rerollWounds1, rerollWoundsObjective.
   */
  function rerolls(f, mods, target) {
    const vs = !!f.rerollVs && f.rerollVs.some(k => hasKeyword(target, k));
    return {
      hits: mods.rerollHits || vs ? 'all' : '',
      wounds:
        mods.rerollWounds || f.twin || vs || (f.rerollWoundsObjective && mods.onObjective)
          ? 'all'
          : f.rerollWounds1
            ? 'ones'
            : '',
    };
  }

  /** Extra attacks from [Blast] / [Blast X]: X (default 1) per five models in the target. */
  function blastBonus(f, target) {
    if (!f.blast) return 0;
    const per = f.blast === true ? 1 : Number(f.blast) || 1;
    return per * Math.floor(alive(target).length / 5);
  }

  /** A model's Feel No Pain (its own, or one it gained); units built without per-model values use the unit's. */
  const fnpOf = (u, m) => (m && m.fnp !== undefined ? m.fnp : u.fnp) || null;

  /** Does a unit have a keyword, whatever its capitals? (Lower-case sets are kept: this runs for every attack.) */
  const lower = new WeakMap();
  function hasKeyword(u, kw) {
    let set = lower.get(u.kw);
    if (!set) lower.set(u.kw, (set = new Set([...u.kw].map(k => k.toLowerCase()))));
    return set.has(kw.toLowerCase());
  }

  /**
   * Apply damage to the target, model by model in casualty order, with Feel No Pain.
   * `carry` (mortal wounds) spills over into the next model; normal damage doesn't.
   * Returns { lost: wounds removed, slain: models killed }.
   */
  function applyDamage(target, dmg, carry, rng) {
    const saved = m => fnpOf(target, m) && rng.d6() >= fnpOf(target, m); // Feel No Pain, per point of damage
    let lost = 0,
      slain = 0;
    if (!carry) {
      const m = target.models.find(x => x.w > 0);
      if (!m) return { lost, slain };
      let d = 0;
      for (let i = 0; i < dmg; i++) if (!saved(m)) d++;
      d = Math.min(d, m.w); // excess damage on one model is lost
      m.w -= d;
      lost = d;
      if (d && m.w <= 0) slain = 1;
      return { lost, slain };
    }
    for (let i = 0; i < dmg; i++) {
      // mortal wounds spill into the next model
      const m = target.models.find(x => x.w > 0);
      if (!m) break;
      if (saved(m)) continue;
      m.w--;
      lost++;
      if (m.w <= 0) slain++;
    }
    return { lost, slain };
  }

  /**
   * Resolve `count` models' attacks with one weapon against `target`.
   * ctx: { distance (edge to edge, inches), stationary, cover, plunging, rng, mods }
   * mods (js/sim/effects.js): { hit, cover, T, Sv, AP, damage, rerollHits, rerollWounds, sustained,
   *   charged (the attacker charged this turn: Lance), onObjective (the target is in range of an objective) }
   * Returns { attacks, hits, wounds, lost, slain }.
   */
  function attack(weapon, count, target, ctx) {
    const { rng } = ctx,
      mods = ctx.mods || {},
      f = withSustained(weapon.flags, mods.sustained);
    const out = { attacks: 0, hits: 0, wounds: 0, lost: 0, slain: 0 };
    const halfRange = weapon.type === 'ranged' && ctx.distance <= weapon.range / 2;

    // Number of attacks.
    for (let i = 0; i < count; i++) {
      let a = SimRng.roll(weapon.A, ctx.rng);
      a += blastBonus(f, target);
      if (f.rapid && halfRange) a += SimRng.roll(f.rapid, rng);
      out.attacks += a;
    }

    // Hits: unmodified 6 always hits (critical; some rules make 5+ critical), 1 always misses; modifiers capped at ±1.
    let hits = 0,
      autoWounds = 0;
    const hitMod = hitModifier(weapon, target, ctx);
    const again = rerolls(f, mods, target);
    for (let i = 0; i < out.attacks; i++) {
      if (f.torrent) {
        hits++;
        continue;
      }
      let r = rng.d6();
      const hit = x => x >= (f.critHit || 6) || (x !== 1 && x + hitMod >= weapon.skill);
      if (again.hits && !hit(r)) r = rng.d6();
      const crit = r >= (f.critHit || 6);
      if (hit(r)) {
        if (crit && f.lethal) autoWounds++;
        else hits++;
        if (crit && f.sustained) hits += SimRng.roll(f.sustained, rng);
      }
    }
    out.hits = hits + autoWounds;

    // Wounds: Anti-X makes lower rolls critical; critical wounds with Devastating Wounds become mortal wounds.
    const T = toughness(target, mods.T || 0),
      need = woundTarget(weapon.S, T);
    const antiOn = f.anti.filter(a => hasKeyword(target, a.keyword)).reduce((n, a) => Math.min(n, a.on), 6);
    const lance = f.lance && mods.charged ? 1 : 0; // +1 to wound
    let wounds = autoWounds,
      mortal = 0;
    for (let i = 0; i < hits; i++) {
      let r = rng.d6();
      const failed = r === 1 || (r + lance < need && r < antiOn);
      if (failed && (again.wounds === 'all' || (again.wounds === 'ones' && r === 1))) r = rng.d6();
      const crit = r >= antiOn;
      if (crit || (r !== 1 && r + lance >= need)) {
        if (crit && f.devastating)
          mortal += SimRng.roll(weapon.D, rng) + (f.melta && halfRange ? SimRng.roll(f.melta, rng) : 0);
        else wounds++;
      }
    }
    out.wounds = wounds + (mortal ? 1 : 0);

    // Saves and damage, one wound at a time against the model taking it.
    for (let i = 0; i < wounds && !isDead(target); i++) {
      const m = target.models.find(x => x.w > 0);
      const sv = saveTarget(m, weapon.AP + (mods.AP || 0), mods.Sv || 0);
      const r = rng.d6();
      if (r !== 1 && r >= sv) continue;
      const roll = SimRng.roll(weapon.D, rng) + (f.melta && halfRange ? SimRng.roll(f.melta, rng) : 0);
      const d = Math.max(1, roll + (mods.damage || 0)); // e.g. -1 Damage, never below 1
      const res = applyDamage(target, d, false, rng);
      out.lost += res.lost;
      out.slain += res.slain;
    }
    if (mortal && !isDead(target)) {
      const res = applyDamage(target, mortal, true, rng);
      out.lost += res.lost;
      out.slain += res.slain;
    }
    return out;
  }

  /**
   * Expected wounds removed by `count` models firing `weapon` at `target` (no dice; used by the AI).
   * ctx.mods counts as in attack(). Approximates keywords; good enough to rank targets and decide charges.
   */
  function expected(weapon, count, target, ctx = {}) {
    if (isDead(target)) return 0;
    const mods = ctx.mods || {},
      f = withSustained(weapon.flags, mods.sustained),
      halfRange = weapon.type === 'ranged' && (ctx.distance || 0) <= weapon.range / 2;
    const again = rerolls(f, mods, target);
    let a = SimRng.mean(weapon.A) + blastBonus(f, target) + (f.rapid && halfRange ? SimRng.mean(f.rapid) : 0);
    a *= count;
    const mod = hitModifier(weapon, target, ctx);
    let pHit = f.torrent ? 1 : Math.max(1, 7 - Math.min(6, Math.max(2, weapon.skill - mod))) / 6;
    if (again.hits && !f.torrent) pHit = 1 - (1 - pHit) ** 2;
    const pCrit = f.torrent ? 0 : (7 - (f.critHit || 6)) / 6;
    let hits = a * pHit + (f.sustained ? a * pCrit * SimRng.mean(f.sustained) : 0);
    const need = Math.max(2, woundTarget(weapon.S, toughness(target, mods.T || 0)) - (f.lance && mods.charged ? 1 : 0));
    let pWound = (7 - need) / 6;
    if (again.wounds === 'all') pWound = 1 - (1 - pWound) ** 2;
    else if (again.wounds) pWound *= 7 / 6;
    const lethal = f.lethal ? a * pCrit : 0;
    const wounds = (hits - lethal) * pWound + lethal;
    const m = alive(target)[0];
    const sv = saveTarget(m, weapon.AP + (mods.AP || 0), mods.Sv || 0);
    const pFail = Math.min(1, (sv - 1) / 6);
    const dmg = Math.min(
      Math.max(1, SimRng.mean(weapon.D) + (f.melta && halfRange ? SimRng.mean(f.melta) : 0) + (mods.damage || 0)),
      m.profile.W,
    );
    const fnp = fnpOf(target, m) ? (fnpOf(target, m) - 1) / 6 : 1;
    return wounds * pFail * dmg * fnp;
  }

  const api = {
    attack,
    expected,
    alive,
    isDead,
    toughness,
    woundTarget,
    saveTarget,
    hitModifier,
    blastBonus,
    applyDamage,
    hasKeyword,
  };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.SimCombat = api;
})(this);
