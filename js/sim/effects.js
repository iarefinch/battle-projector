/**
 * Army rules, detachment rules and stratagems in the simulator.
 *
 * The rules themselves are written up in each army.json in our own words; the parts the simulator
 * applies carry a small `sim` description beside them (docs/simulator.md, "Army effects"):
 *
 *   army rule      "sim": { "status": "afflicted", "range": { "byRound": [3, 6, 9], "max": 12 }, "effects": { "T": -1 } }
 *     its options  "sim": { "effects": { "Sv": 1 } }               (the option chosen in the list, else the first)
 *                  "sim": { "actAfterAdvance": true, "notKeyword": "Legions of Excess" }   (shoot and charge after Advancing)
 *   detachment     "sim": { "secureObjective": true, "status": "afflicted" }
 *                  "sim": { "pairing": { "keyword": "Legions of Excess", "range": 6, "effects": { "sustained": 1 } } }
 *                    units with the keyword and units without it boost each other while within range
 *   stratagem      "sim": { "use": "defend" | "attack" | "command" | "charge" | "afterKill", "effects": { … }, … }
 *     who it's for: "keyword", "notKeyword"; when: "phase", "vsStatus"; afterKill: "by" (the killer) and "range"
 *
 * Effects on a unit with a status (the enemies that are Afflicted): T, Sv (worse by n), M, OC (to a minimum of 1),
 * hitMelee and hitRanged (to its own attacks). Stratagem effects: damage (to attacks on the unit), rerollHits,
 * rerollWounds, statusRange (inches added to the status range until your next Command phase), hit (to attacks on
 * the unit), heal (wounds given back to one model), returnModels ({ keyword, models }), charge (it may charge now).
 *
 *   SimEffects.fromArmy(army, list) -> the side's effects (attached to each of its units by SimData.buildArmy)
 *   SimEffects.refresh(st)          -> recompute every unit's statuses and modifiers (call at each phase)
 *   SimEffects.commandPhase(st, side, events) -> Command Points, secured objectives, command stratagems
 *   SimEffects.baseMods(st, attacker, target, phase) -> the modifiers without any stratagem (what the AI estimates with)
 *   SimEffects.attackMods(st, attacker, target, phase, events) -> { hit, rerollHits, rerollWounds, T, Sv, damage, cover }
 *   SimEffects.newPhase(st)         -> forget which stratagems were used, and which targets were picked, this phase
 *   SimEffects.pick(st, unit, target) / mayPick(st, unit, target) -> the limit on units acting after an Advance
 *   SimEffects.chargeStrat(st, unit, choose, events) -> a charge target a stratagem allows, or null
 *   SimEffects.afterKill(st, killer, phase, events, charge) -> stratagems used when a unit destroys another
 *
 * Stratagems are used by simple rules (each once per phase, one per unit per phase, CP paid): see useStrat.
 * Shared by browser, worker and Node (global `SimEffects`).
 */
(function (root) {
  'use strict';

  const node = typeof module === 'object' && module.exports;
  // Looked up when used, so a page can load this file for fromArmy alone.
  const geo = () => (node ? require('./geometry.js') : root.SimGeo);
  const combat = () => (node ? require('./combat.js') : root.SimCombat);
  const SimGeo = { dist: (p, q) => geo().dist(p, q) };
  const SimCombat = { expected: (...a) => combat().expected(...a) };
  const rng = () => (node ? require('./rng.js') : root.SimRng);
  const abilities = () => (node ? require('./abilities.js') : root.SimAbilities);

  const norm = s =>
    String(s || '')
      .toLowerCase()
      .trim();
  const alive = u => u.models.some(m => m.w > 0) && !u.reserve;
  const hasKw = (u, k) => [...(u.kw || [])].some(x => norm(x) === norm(k));
  /** Does a unit fit a description's `keyword` / `notKeyword`? */
  const fits = (u, d = {}) =>
    (!d.keyword || hasKw(u, d.keyword)) && (!d.notKeyword || !hasKw(u, d.notKeyword));
  const gap = (u, v) => SimGeo.dist(u.pos, v.pos) - u.r - v.r;

  const none = () => ({ statuses: [], secure: null, pairing: null, advance: null, stratagems: [] });

  /** The effects a side's army brings: statuses it inflicts, its detachment rule and stratagems. */
  function fromArmy(army, list) {
    const fx = none();
    if (!army) return fx;
    const picked = (list && list.choices) || {}; // { "Nurgle's Gift (Aura)": "Rattlejoint Ague" }
    for (const r of army.armyRules || []) {
      if (r.sim && r.sim.actAfterAdvance)
        fx.advance = { from: r.name, keyword: r.sim.keyword, notKeyword: r.sim.notKeyword };
      if (!r.sim || !r.sim.status) continue;
      const options = (r.options || []).filter(o => o.sim);
      const choice = options.find(o => norm(o.name) === norm(picked[r.name])) || options[0] || null;
      fx.statuses.push({
        name: r.sim.status,
        from: r.name,
        option: choice ? choice.name : null,
        range: r.sim.range || { byRound: [6] },
        effects: { ...(r.sim.effects || {}), ...((choice && choice.sim.effects) || {}) },
      });
    }
    const dets = (army.detachments || []).filter(d =>
      ((list && list.detachments) || []).some(x => norm(x.name) === norm(d.name)),
    );
    for (const d of dets) {
      if (d.rule && d.rule.sim && d.rule.sim.secureObjective)
        fx.secure = { from: d.rule.name, status: d.rule.sim.status || null };
      if (d.rule && d.rule.sim && d.rule.sim.pairing)
        fx.pairing = { from: d.rule.name, ...d.rule.sim.pairing };
      for (const s of d.stratagems || [])
        if (s.sim && s.sim.use) fx.stratagems.push({ name: s.name, cp: s.cp || 1, ...s.sim });
    }
    return fx;
  }

  const fxOf = (st, side) => {
    const u = st.units.find(x => x.side === side && x.armyFx);
    return (u && u.armyFx) || none();
  };

  /** A status's range this battle round, with any bonus from stratagems. */
  function statusRange(st, side, status) {
    const by = status.range.byRound || [6];
    const base = by[Math.min(by.length, Math.max(1, st.round)) - 1];
    const bonus = (st.rangeBonus && st.rangeBonus[side]) || 0;
    return Math.min(status.range.max || 99, base + bonus);
  }

  /**
   * Work out every unit's statuses (e.g. Afflicted) and the modifiers they bring: T, Sv, M, OC,
   * hit modifiers to its own attacks, and whether its ranged targets count as in cover.
   */
  function refresh(st) {
    for (const u of st.units) {
      u.status = {};
      u.mods = { T: 0, Sv: 0, M: 0, OC: 0, hitMelee: 0, hitRanged: 0, givesCover: false, sustained: 0, ...abilities().NONE };
    }
    for (const side of ['a', 'b']) {
      const fx = fxOf(st, side);
      const mine = st.units.filter(u => u.side === side && alive(u));
      for (const u of mine) u.actsAfterAdvance = !!fx.advance && fits(u, fx.advance);
      if (fx.pairing) {
        const { keyword, range, effects } = fx.pairing;
        for (const u of mine)
          if (mine.some(v => hasKw(v, keyword) !== hasKw(u, keyword) && gap(u, v) <= range))
            u.mods.sustained = effects.sustained || 0;
      }
      for (const s of fx.statuses) {
        const range = statusRange(st, side, s);
        for (const v of st.units.filter(x => x.side !== side && alive(x))) {
          const near = mine.some(u => SimGeo.dist(u.pos, v.pos) - u.r - v.r <= range);
          const onSecured =
            fx.secure &&
            fx.secure.status === s.name &&
            (st.secured[side] || []).some(
              i =>
                st.obj[i] === side && SimGeo.dist(v.pos, st.board.objectives[i]) - v.r <= st.cfg.controlRange,
            );
          const marked = (v.marks || []).some(m => m.status === s.name && m.by === side);
          if (near || onSecured || marked) inflict(v, s);
        }
      }
    }
    abilities().refresh(st);
    for (const u of st.units) u.move = Math.max(0, u.baseMove + u.mods.M);
  }
  function inflict(v, s) {
    if (v.status[s.name]) return;
    v.status[s.name] = true;
    const e = s.effects;
    for (const k of ['T', 'Sv', 'M', 'OC', 'hitMelee', 'hitRanged']) v.mods[k] += e[k] || 0;
    if (e.givesCover) v.mods.givesCover = true;
  }

  const newPhase = st => {
    st.usedStrat = { a: new Set(), b: new Set() };
    st.stratUnits = new Set();
    st.picked = new Map(); // target id -> ids of the units that shot at, charged or fought it this phase
  };

  /** Note that `u` picked `v` as a target. */
  function pick(st, u, v) {
    if (!st.picked) st.picked = new Map();
    if (!st.picked.has(v.id)) st.picked.set(v.id, new Set());
    st.picked.get(v.id).add(u.id);
  }
  /** A unit acting after an Advance can't pick a target another friendly unit already picked this phase. */
  function mayPick(st, u, v) {
    if (!u.advanced || !u.actsAfterAdvance) return true;
    return ![...((st.picked && st.picked.get(v.id)) || [])].some(id => id !== u.id);
  }

  /** Pay for and record a stratagem, if the side can (CP, once per phase, one per unit per phase). */
  function useStrat(st, side, s, unit, events, what) {
    if (st.cp[side] < s.cp || st.usedStrat[side].has(s.name) || (unit && st.stratUnits.has(unit.id)))
      return false;
    st.cp[side] -= s.cp;
    st.usedStrat[side].add(s.name);
    if (unit) st.stratUnits.add(unit.id);
    st.stratsUsed[side].push(s.name);
    events.push({ k: 'note', name: `${st.names[side]}: ${s.name}${what ? ` (${what})` : ''}, ${s.cp} CP` });
    return true;
  }

  /** Command phase: both players gain CP, then the active side secures an objective and uses command stratagems. */
  function commandPhase(st, side, events) {
    for (const s of ['a', 'b']) st.cp[s] += st.cfg.cpPerCommand;
    if (st.rangeBonus) st.rangeBonus[side] = 0; // "until your next Command phase" ends now
    const fx = fxOf(st, side);
    if (fx.secure) {
      // Secure the held objective with the most enemies near it (they become Afflicted), else any held one.
      const held = st.obj
        .map((c, i) => (c === side ? i : -1))
        .filter(i => i >= 0 && !(st.secured[side] || []).includes(i));
      if (held.length) {
        const crowd = i =>
          st.units.filter(v => v.side !== side && alive(v) && SimGeo.dist(v.pos, st.board.objectives[i]) < 12)
            .length;
        const i = held.reduce((a, b) => (crowd(b) > crowd(a) ? b : a));
        (st.secured[side] = st.secured[side] || []).push(i);
        events.push({
          k: 'note',
          name: `${st.names[side]}: ${fx.secure.from} secures ${st.board.objectives[i].name || `objective ${i + 1}`}`,
        });
      }
    }
    refresh(st);
    for (const s of fx.stratagems.filter(x => x.use === 'command')) {
      if (!(s.effects && s.effects.statusRange) || !fx.statuses.length) continue;
      // Worth it when the extra range would reach at least one more enemy unit.
      const status = fx.statuses[0];
      const range = statusRange(st, side, status);
      const mine = st.units.filter(u => u.side === side && alive(u));
      const gain = st.units.filter(
        v =>
          v.side !== side &&
          alive(v) &&
          !v.status[status.name] &&
          mine.some(u => SimGeo.dist(u.pos, v.pos) - u.r - v.r <= range + s.effects.statusRange),
      ).length;
      if (
        gain &&
        st.cp[side] >= s.cp + 1 &&
        useStrat(st, side, s, null, events, `+${s.effects.statusRange}" range`)
      ) {
        st.rangeBonus[side] = (st.rangeBonus[side] || 0) + s.effects.statusRange;
        refresh(st);
      }
    }
  }

  /** Modifiers for an attack from army rules and abilities alone: no stratagems, nothing spent. */
  function baseMods(st, attacker, target, phase) {
    const ranged = phase === 'shooting',
      a = attacker.mods,
      t = target.mods;
    return {
      hit: (ranged ? a.hitRanged : a.hitMelee) + ((ranged ? t.defHitRanged : t.defHitMelee) || 0),
      cover: ranged && !!(a.givesCover || t.inCover),
      T: t.T,
      Sv: t.Sv,
      AP: ranged ? 0 : a.apMelee || 0,
      damage: t.defDamage || 0,
      rerollHits: false,
      rerollWounds: false,
      sustained: a.sustained || 0,
      charged: !ranged && !!attacker.charged,
      onObjective: (st.board.objectives || []).some(o => SimGeo.dist(target.pos, o) - target.r <= st.cfg.controlRange),
    };
  }

  /**
   * Modifiers for `attacker` attacking `target` in `phase` ('shooting' | 'fight'), using stratagems when
   * they pay off: the defender's first (e.g. -1 Damage), then the attacker's (e.g. re-rolls).
   * A stratagem used on a unit lasts for the rest of the phase (st.phaseFx).
   */
  function attackMods(st, attacker, target, phase, weapons, events, cover = false) {
    const out = baseMods(st, attacker, target, phase);
    const phaseFx = (st.phaseFx = st.phaseFx || {});
    // Defender: worth it when this attack could take a big bite out of a valuable unit.
    const def = target.side;
    for (const s of fxOf(st, def).stratagems.filter(x => x.use === 'defend')) {
      if (phaseFx[target.id] && phaseFx[target.id][s.name]) continue;
      if ((s.phase && s.phase !== phase) || !fits(target, s)) continue;
      // Hit modifiers stop at -1: no use on a unit that already has it (cover, Stealth).
      if (s.effects.hit && !s.effects.damage && (cover || out.cover || target.stealth || out.hit <= -1))
        continue;
      const threat = weapons.reduce((n, g) => n + SimCombat.expected(g.weapon, g.count, target, {}), 0);
      const left = target.models.reduce((n, m) => n + Math.max(0, m.w), 0);
      if (
        target.pts >= 100 &&
        threat >= Math.max(4, left * 0.3) &&
        useStrat(st, def, s, target, events, target.name)
      )
        (phaseFx[target.id] = phaseFx[target.id] || {})[s.name] = s.effects;
    }
    // Attacker: e.g. re-rolls against units with a status.
    for (const s of fxOf(st, attacker.side).stratagems.filter(x => x.use === 'attack')) {
      if (s.phase && s.phase !== phase) continue;
      if (!fits(attacker, s)) continue;
      if (s.vsStatus && !target.status[s.vsStatus]) continue;
      if (phaseFx[attacker.id] && phaseFx[attacker.id][s.name]) continue;
      if (useStrat(st, attacker.side, s, attacker, events, attacker.name))
        (phaseFx[attacker.id] = phaseFx[attacker.id] || {})[s.name] = s.effects;
    }
    for (const e of Object.values(phaseFx[target.id] || {})) {
      out.damage += e.damage || 0;
      out.hit += e.hit || 0;
    }
    for (const e of Object.values(phaseFx[attacker.id] || {})) {
      if (e.rerollHits) out.rerollHits = true;
      if (e.rerollWounds) out.rerollWounds = true;
    }
    return out;
  }

  /**
   * A stratagem that lets a unit charge after Advancing, at an enemy already engaged with the rest of the army.
   * `choose(filter)` returns the best target among those the filter lets through (SimAI.chargeTarget).
   */
  function chargeStrat(st, u, choose, events) {
    if (!u.advanced) return null;
    for (const s of fxOf(st, u.side).stratagems.filter(x => x.use === 'charge' && fits(u, x))) {
      const friends = st.units.filter(
        f => f.side === u.side && f !== u && alive(f) && hasKw(f, s.keyword) === false,
      );
      const v = choose(x => friends.some(f => gap(f, x) <= geo().ENGAGEMENT));
      if (v && useStrat(st, u.side, s, u, events, u.name)) return v;
    }
    return null;
  }

  const missing = u => u.models.filter(m => m.w <= 0 && !m.leader);

  /** How much a heal or returned models would give a unit, in wounds; 0 when it has nothing to regain. */
  function healWorth(u, e) {
    if (e.returnModels && hasKw(u, e.returnModels.keyword)) {
      const lost = missing(u);
      return Math.min(lost.length, rng().mean(e.returnModels.models)) * (lost.length ? lost[0].profile.W : 0);
    }
    return Math.min(e.heal || 0, Math.max(0, ...u.models.filter(m => m.w > 0).map(m => m.profile.W - m.w)));
  }
  function healUnit(st, u, e) {
    if (e.returnModels && hasKw(u, e.returnModels.keyword)) {
      const back = missing(u).slice(0, rng().roll(e.returnModels.models, st.rng));
      back.forEach(m => (m.w = m.profile.W));
      return `${back.length} models return to ${u.name}`;
    }
    const m = u.models.filter(x => x.w > 0).reduce((a, b) => (b.profile.W - b.w > a.profile.W - a.w ? b : a));
    const n = Math.min(e.heal || 0, m.profile.W - m.w);
    m.w += n;
    return `${u.name} regains ${n} wounds`;
  }

  /**
   * `killer` just destroyed an enemy unit: use a stratagem that answers it on a friendly unit nearby.
   * Healing is used when it gives back at least 3 wounds' worth; a charge when there's a decent target
   * (`charge(unit)` picks one, or returns null) and the unit can still fight this phase.
   * Returns { unit, target } when a unit should now charge, else null.
   */
  function afterKill(st, killer, phase, events, charge) {
    for (const s of fxOf(st, killer.side).stratagems.filter(x => x.use === 'afterKill')) {
      if ((s.phase && s.phase !== phase) || !fits(killer, s.by)) continue;
      if (st.cp[killer.side] < s.cp || st.usedStrat[killer.side].has(s.name)) continue;
      const near = st.units.filter(
        u =>
          u.side === killer.side &&
          u !== killer &&
          alive(u) &&
          fits(u, s) &&
          !st.stratUnits.has(u.id) &&
          gap(u, killer) <= s.range,
      );
      if (s.effects.charge) {
        for (const unit of near.filter(u => !u.fought).sort((x, y) => y.pts - x.pts)) {
          const target = charge(unit);
          if (target && useStrat(st, killer.side, s, unit, events, unit.name)) return { unit, target };
        }
        continue;
      }
      const best = near.reduce(
        (a, b) => (a && healWorth(a, s.effects) >= healWorth(b, s.effects) ? a : b),
        null,
      );
      if (best && healWorth(best, s.effects) >= 3 && useStrat(st, killer.side, s, best, events, best.name))
        events.push({ k: 'note', name: healUnit(st, best, s.effects) });
    }
    return null;
  }

  const api = {
    fromArmy,
    refresh,
    commandPhase,
    baseMods,
    attackMods,
    newPhase,
    statusRange,
    pick,
    mayPick,
    chargeStrat,
    afterKill,
  };
  if (node) module.exports = api;
  else root.SimEffects = api;
})(this);
