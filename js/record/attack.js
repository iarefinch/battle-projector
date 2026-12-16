/**
 * Recording a game: the numbers for one attack, and what its damage does.
 *
 * Players roll real dice; this tells them what to roll and what they need, then turns the counts they
 * type in into wounds and models lost. Units are those built by the simulator from the army lists
 * (js/sim/datasheets.js): models with profiles, weapons and parsed weapon rules.
 *
 *   RecordAttack.weapons(unit, type)          -> [{ name, type, count, weapon }] the weapons carried, by profile
 *   RecordAttack.plan(attacker, target, name, { halfRange, stationary, cover, charged })
 *       -> { attacks, hit, wound, save, damage, fnp, notes }
 *          attacks: { n, dice? }      n when it's a fixed number, else dice to roll ("3 × D6 + 2")
 *          hit:     { auto } | { need, crit, lethal, sustained }
 *          wound:   { need, crit, devastating, twin, T, S }
 *          save:    { need (7 = none), inv, cover }
 *          damage:  { n } | { dice }     per failed save
 *          fnp:     n or null
 *   RecordAttack.allocate(target, damages, { mortal, fnpSaved })
 *       -> { dealt, lost, destroyed }   changes the target's models (w); damages = one value per failed save
 *
 * Pure: no page access. Uses SimCombat (wound and save rolls) and SimRng (dice text).
 */
(function (root) {
  'use strict';

  const node = typeof module === 'object' && module.exports;
  const SimCombat = node ? require('../sim/combat.js') : root.SimCombat;

  const alive = u => u.models.filter(m => m.w > 0);
  const isNum = v => typeof v === 'number' || /^\d+$/.test(String(v));
  const kw = u => [...(u.kw || [])].map(k => String(k).toLowerCase());

  /** Weapons the unit's living models carry, one entry per weapon profile, with how many models carry it. */
  function weapons(unit, type) {
    const by = new Map();
    for (const m of alive(unit))
      for (const w of m.weapons || []) {
        if (type && w.type !== type) continue;
        const e = by.get(w.name) || { name: w.name, type: w.type, count: 0, weapon: w };
        e.count++;
        by.set(w.name, e);
      }
    return [...by.values()];
  }

  /** "3 × D6 + 2" style text for `count` models each making `a` attacks, plus a flat bonus. */
  function diceText(count, a, bonus) {
    const each = isNum(a) ? null : String(a).toUpperCase();
    if (!each) return null;
    return `${count} × ${each}${bonus ? ` + ${bonus}` : ''}`;
  }

  function plan(attacker, target, name, opts = {}) {
    const e = weapons(attacker).find(x => x.name === name);
    if (!e) throw new Error(`${attacker.name} has no ${name}`);
    const w = e.weapon,
      f = w.flags || {},
      notes = [];
    const ranged = w.type === 'ranged';

    // Attacks: per model, plus Blast (per 5 target models) and Rapid Fire at half range.
    const blast = SimCombat.blastBonus(f, target);
    const rapid = f.rapid && opts.halfRange ? (isNum(f.rapid) ? Number(f.rapid) : f.rapid) : 0;
    let attacks;
    if (isNum(w.A) && isNum(rapid || 0)) attacks = { n: e.count * (Number(w.A) + Number(rapid || 0)) + blast };
    else attacks = { dice: diceText(e.count, w.A, blast) || `${e.count} × (${w.A} + ${rapid})` };
    if (blast) notes.push(`Blast: +${blast} attack${blast > 1 ? 's' : ''} for the target's size`);
    if (rapid) notes.push(`Rapid Fire: +${rapid} per model at half range`);

    // Hit roll.
    const mod = SimCombat.hitModifier(w, target, { stationary: !!opts.stationary, cover: !!opts.cover });
    const crit = f.critHit || 6;
    const hit = f.torrent
      ? { auto: true }
      : { need: Math.min(6, Math.max(2, w.skill - mod)), crit, lethal: !!f.lethal, sustained: f.sustained || 0 };
    if (f.torrent) notes.push('Torrent: hits automatically');
    if (!f.torrent && mod) notes.push(`${mod > 0 ? '+1' : '-1'} to hit (${mod > 0 ? 'Heavy, stood still' : 'cover or a rule'})`);
    if (hit.lethal) notes.push(`Lethal Hits: a ${crit}+ to hit wounds automatically (count it as a wound)`);
    if (hit.sustained) notes.push(`Sustained Hits ${hit.sustained}: a ${crit}+ to hit scores ${hit.sustained} extra hit${hit.sustained === 1 ? '' : 's'}`);

    // Wound roll: against the bodyguard's Toughness while any are left.
    const T = SimCombat.toughness(target);
    const S = Number(w.S) + (opts.strength || 0);
    let need = SimCombat.woundTarget(S, T);
    if (opts.charged && (f.other || []).some(x => /lance/i.test(x))) {
      need = Math.max(2, need - 1);
      notes.push('Lance: +1 to wound after charging');
    }
    const anti = (f.anti || []).filter(a => kw(target).includes(String(a.keyword).toLowerCase())).reduce((n, a) => Math.min(n, a.on), 6);
    const wound = { need, crit: anti, devastating: !!f.devastating, twin: !!f.twin, T, S };
    if (anti < 6) notes.push(`Anti: a ${anti}+ to wound is a critical wound`);
    if (wound.devastating) notes.push(`Devastating Wounds: a critical wound (${anti}+) becomes mortal wounds, no save`);
    if (wound.twin) notes.push('Twin-linked: re-roll failed wound rolls');

    // Save: the first living bodyguard model's, with cover, against AP.
    const m = alive(target).find(x => !x.leader) || alive(target)[0];
    const cover = ranged && !!opts.cover && !f.ignoresCover;
    let sv = m ? SimCombat.saveTarget(m, Number(w.AP) || 0) : 7;
    const armour = m ? m.profile.Sv - (Number(w.AP) || 0) : 7;
    if (cover && m && armour - 1 < sv && !(m.profile.Sv <= 3 && !w.AP)) sv = Math.max(2, Math.min(sv, armour - 1));
    const save = { need: sv > 6 ? 7 : sv, inv: m && m.profile.inv ? m.profile.inv : null, cover };
    if (cover) notes.push('Cover: +1 to the save');

    // Damage per failed save; Melta adds at half range.
    const melta = f.melta && opts.halfRange ? f.melta : 0;
    const damage =
      isNum(w.D) && isNum(melta || 0) ? { n: Number(w.D) + Number(melta || 0) } : { dice: `${w.D}${melta ? ` + ${melta}` : ''}` };
    if (melta) notes.push(`Melta: +${melta} damage at half range`);

    const fnp = m ? m.fnp || target.fnp || null : null;
    return { weapon: w.name, models: e.count, attacks, hit, wound, save, damage, fnp, notes };
  }

  /**
   * Apply damage to the target: each failed save's damage goes to one model (wounded models first, the
   * bodyguard before leaders); extra damage on a model is lost. Mortal wounds spill over from model to
   * model. `fnpSaved` points of damage are ignored (Feel No Pain), taken off the last damage applied.
   */
  function allocate(target, damages, { mortal = 0, fnpSaved = 0 } = {}) {
    const order = () =>
      alive(target).sort((x, y) => x.leader - y.leader || (x.w < x.profile.W ? -1 : 0) - (y.w < y.profile.W ? -1 : 0));
    let ignore = fnpSaved,
      dealt = 0,
      lost = 0;
    const list = damages.map(Number).filter(d => d > 0);
    // Feel No Pain: taken off the end, one point at a time.
    for (let i = list.length - 1; i >= 0 && ignore > 0; i--) {
      const cut = Math.min(list[i], ignore);
      list[i] -= cut;
      ignore -= cut;
    }
    let mw = Math.max(0, mortal - ignore);
    for (const d of list) {
      const m = order()[0];
      if (!m || !d) continue;
      const take = Math.min(d, m.w);
      m.w -= take;
      dealt += take;
      if (m.w <= 0) lost++;
    }
    while (mw > 0) {
      const m = order()[0];
      if (!m) break;
      const take = Math.min(mw, m.w);
      m.w -= take;
      mw -= take;
      dealt += take;
      if (m.w <= 0) lost++;
    }
    return { dealt, lost, destroyed: !alive(target).length };
  }

  const api = { weapons, plan, allocate };
  if (node) module.exports = api;
  else root.RecordAttack = api;
})(this);
