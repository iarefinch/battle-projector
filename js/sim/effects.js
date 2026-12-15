/**
 * Army rules, detachment rules and stratagems in the simulator.
 *
 * The rules themselves are written up in each army.json in our own words; the parts the simulator
 * applies carry a small `sim` description beside them (docs/simulator.md, "Army effects"):
 *
 *   army rule      "sim": { "status": "afflicted", "range": { "byRound": [3, 6, 9], "max": 12 }, "effects": { "T": -1 } }
 *     its options  "sim": { "effects": { "Sv": 1 } }               (the option chosen in the list, else the first)
 *   detachment     "sim": { "secureObjective": true, "status": "afflicted" }
 *   stratagem      "sim": { "use": "defend" | "attack" | "command", "effects": { … }, "vsStatus"?, "phase"?, "keyword"? }
 *
 * Effects on a unit with a status (the enemies that are Afflicted): T, Sv (worse by n), M, OC (to a minimum of 1),
 * hitMelee and hitRanged (to its own attacks). Stratagem effects: damage (to attacks on the unit), rerollHits,
 * rerollWounds, statusRange (inches added to the status range until your next Command phase).
 *
 *   SimEffects.fromArmy(army, list) -> the side's effects (attached to each of its units by SimData.buildArmy)
 *   SimEffects.refresh(st)          -> recompute every unit's statuses and modifiers (call at each phase)
 *   SimEffects.commandPhase(st, side, events) -> Command Points, secured objectives, command stratagems
 *   SimEffects.attackMods(st, attacker, target, phase, events) -> { hit, rerollHits, rerollWounds, T, Sv, damage, cover }
 *   SimEffects.newPhase(st)         -> forget which stratagems were used this phase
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

  const norm = s => String(s || '').toLowerCase().trim();
  const alive = u => u.models.some(m => m.w > 0) && !u.reserve;
  const hasKw = (u, k) => [...(u.kw || [])].some(x => norm(x) === norm(k));

  /** The effects a side's army brings: statuses it inflicts, its detachment rule and stratagems. */
  function fromArmy(army, list) {
    const fx = { statuses: [], secure: null, stratagems: [] };
    if (!army) return fx;
    const picked = (list && list.choices) || {}; // { "Nurgle's Gift (Aura)": "Rattlejoint Ague" }
    for (const r of army.armyRules || []) {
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
    const dets = (army.detachments || []).filter(d => ((list && list.detachments) || []).some(x => norm(x.name) === norm(d.name)));
    for (const d of dets) {
      if (d.rule && d.rule.sim && d.rule.sim.secureObjective) fx.secure = { from: d.rule.name, status: d.rule.sim.status || null };
      for (const s of d.stratagems || []) if (s.sim && s.sim.use) fx.stratagems.push({ name: s.name, cp: s.cp || 1, ...s.sim });
    }
    return fx;
  }

  const fxOf = (st, side) => {
    const u = st.units.find(x => x.side === side && x.armyFx);
    return (u && u.armyFx) || { statuses: [], secure: null, stratagems: [] };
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
      u.mods = { T: 0, Sv: 0, M: 0, OC: 0, hitMelee: 0, hitRanged: 0, givesCover: false };
    }
    for (const side of ['a', 'b']) {
      const fx = fxOf(st, side);
      const mine = st.units.filter(u => u.side === side && alive(u));
      for (const s of fx.statuses) {
        const range = statusRange(st, side, s);
        for (const v of st.units.filter(x => x.side !== side && alive(x))) {
          const near = mine.some(u => SimGeo.dist(u.pos, v.pos) - u.r - v.r <= range);
          const onSecured =
            fx.secure &&
            fx.secure.status === s.name &&
            (st.secured[side] || []).some(i => st.obj[i] === side && SimGeo.dist(v.pos, st.board.objectives[i]) - v.r <= st.cfg.controlRange);
          if (near || onSecured) inflict(v, s);
        }
      }
    }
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
  };

  /** Pay for and record a stratagem, if the side can (CP, once per phase, one per unit per phase). */
  function useStrat(st, side, s, unit, events, what) {
    if (st.cp[side] < s.cp || st.usedStrat[side].has(s.name) || (unit && st.stratUnits.has(unit.id))) return false;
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
      const held = st.obj.map((c, i) => (c === side ? i : -1)).filter(i => i >= 0 && !(st.secured[side] || []).includes(i));
      if (held.length) {
        const crowd = i => st.units.filter(v => v.side !== side && alive(v) && SimGeo.dist(v.pos, st.board.objectives[i]) < 12).length;
        const i = held.reduce((a, b) => (crowd(b) > crowd(a) ? b : a));
        (st.secured[side] = st.secured[side] || []).push(i);
        events.push({ k: 'note', name: `${st.names[side]}: ${fx.secure.from} secures ${st.board.objectives[i].name || `objective ${i + 1}`}` });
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
      if (gain && st.cp[side] >= s.cp + 1 && useStrat(st, side, s, null, events, `+${s.effects.statusRange}" range`)) {
        st.rangeBonus[side] = (st.rangeBonus[side] || 0) + s.effects.statusRange;
        refresh(st);
      }
    }
  }

  /**
   * Modifiers for `attacker` attacking `target` in `phase` ('shooting' | 'fight'), using stratagems when
   * they pay off: the defender's first (e.g. -1 Damage), then the attacker's (e.g. re-rolls).
   * A stratagem used on a unit lasts for the rest of the phase (st.phaseFx).
   */
  function attackMods(st, attacker, target, phase, weapons, events) {
    const ranged = phase === 'shooting';
    const out = {
      hit: ranged ? attacker.mods.hitRanged : attacker.mods.hitMelee,
      cover: ranged && attacker.mods.givesCover,
      T: target.mods.T,
      Sv: target.mods.Sv,
      damage: 0,
      rerollHits: false,
      rerollWounds: false,
    };
    const phaseFx = (st.phaseFx = st.phaseFx || {});
    // Defender: worth it when this attack could take a big bite out of a valuable unit.
    const def = target.side;
    for (const s of fxOf(st, def).stratagems.filter(x => x.use === 'defend')) {
      if (phaseFx[target.id] && phaseFx[target.id][s.name]) continue;
      const threat = weapons.reduce((n, g) => n + SimCombat.expected(g.weapon, g.count, target, {}), 0);
      const left = target.models.reduce((n, m) => n + Math.max(0, m.w), 0);
      if (target.pts >= 100 && threat >= Math.max(4, left * 0.3) && useStrat(st, def, s, target, events, target.name))
        (phaseFx[target.id] = phaseFx[target.id] || {})[s.name] = s.effects;
    }
    // Attacker: e.g. re-rolls against units with a status.
    for (const s of fxOf(st, attacker.side).stratagems.filter(x => x.use === 'attack')) {
      if (s.phase && s.phase !== phase) continue;
      if (s.keyword && !hasKw(attacker, s.keyword)) continue;
      if (s.vsStatus && !target.status[s.vsStatus]) continue;
      if (phaseFx[attacker.id] && phaseFx[attacker.id][s.name]) continue;
      if (useStrat(st, attacker.side, s, attacker, events, attacker.name))
        (phaseFx[attacker.id] = phaseFx[attacker.id] || {})[s.name] = s.effects;
    }
    for (const e of Object.values(phaseFx[target.id] || {})) out.damage += e.damage || 0;
    for (const e of Object.values(phaseFx[attacker.id] || {})) {
      if (e.rerollHits) out.rerollHits = true;
      if (e.rerollWounds) out.rerollWounds = true;
    }
    return out;
  }

  const api = { fromArmy, refresh, commandPhase, attackMods, newPhase, statusRange };
  if (node) module.exports = api;
  else root.SimEffects = api;
})(this);
