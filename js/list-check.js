/**
 * List checks: an army list (docs/army-list-format.md) read against its army's datasheets and
 * army.json: points per unit size, model counts, wargear and option limits, enhancements, warlord,
 * leaders, detachments and the battle size. Issues are advice, not errors: a list that breaks a rule
 * is still a list (it may be from a different app data version).
 *
 *   ListCheck.check(list, { army, datasheets }) →
 *     { total, limit, units: [{ unit, ds, expected, carried, issues }], issues }
 *   army: army.json; datasheets: the army's datasheets (array or { file: ds })
 *
 * Also: ListCheck.carried(unit) (gear name → count) and ListCheck.findDatasheet(name, datasheets).
 * Shared by browser and Node (global `ListCheck`).
 */
(function (root) {
  'use strict';

  const node = typeof module === 'object' && module.exports;
  const M = node ? require('./datasheet-model.js') : root.DatasheetModel;

  /** The datasheet for a unit name (name or aliases, case and punctuation ignored). */
  function findDatasheet(name, datasheets) {
    const all = Array.isArray(datasheets) ? datasheets : Object.values(datasheets || {});
    return all.find(ds => M.same(ds.name, name) || (ds.aliases || []).some(a => M.same(a, name))) || null;
  }

  /** Every piece of gear the unit carries, with counts: { name: count }. */
  function carried(u) {
    const out = {};
    const add = (g, times = 1) => (out[g.name] = (out[g.name] || 0) + (g.count || 1) * times);
    (u.wargear || []).forEach(g => add(g));
    (u.models || []).forEach(m => (m.wargear || []).forEach(g => add(g)));
    return out;
  }

  /** Models in the unit by profile name: { name: count }. Single-model units count as one of themselves. */
  function modelCounts(u, ds) {
    if (!(u.models || []).length) {
      const only = ds && M.models(ds).length === 1 ? M.models(ds)[0].profile : u.name;
      return { [only]: u.modelCount || 1 };
    }
    const out = {};
    u.models.forEach(m => {
      const name = ds && M.profile(ds, m.name) ? M.profile(ds, m.name).name : m.name;
      out[name] = (out[name] || 0) + m.count;
    });
    return out;
  }

  const isCharacter = ds => (ds.keywords || []).some(k => M.same(k, 'Character'));

  /** How many times the unit took an option: copies of each choice's first item beyond the defaults. */
  function optionTaken(o, ds, u) {
    const gear = {};
    const rows = (u.models || []).length ? u.models : [{ name: u.name, count: 1, wargear: u.wargear || [] }];
    for (const m of rows) {
      const prof = M.profile(ds, m.name);
      const type = prof ? prof.name : m.name;
      if (o.profile && !M.same(type, o.profile)) continue;
      const base = M.loadout(ds, type);
      for (const g of m.wargear || []) {
        if (base.some(b => M.same(b, g.name))) continue;
        gear[M.key(g.name)] = (gear[M.key(g.name)] || 0) + (g.count || 1);
      }
    }
    // A choice can hold the same item twice ("two plaguespitters"): one take gives that many copies.
    return (o.choices || []).reduce((t, c) => {
      if (!c.length) return t;
      const per = c.filter(x => M.same(x, c[0])).length;
      return t + Math.floor((gear[M.key(c[0])] || 0) / per);
    }, 0);
  }

  /** Issues with one unit against its datasheet. */
  function checkUnit(u, ds, enhPoints = 0, nth = 1) {
    const issues = [];
    const n = u.modelCount || 1;
    const sizes = M.sizes(ds);
    const base = M.pointsFor(ds, n, nth);
    const expected = base === null ? null : base + enhPoints; // the app counts enhancements in the unit
    if (!sizes.length) issues.push('No points typed in for this datasheet yet.');
    else if (expected === null)
      issues.push(`${n} model${n === 1 ? '' : 's'} isn't a listed size (${sizes.map(s => s.models).join(', ')}).`);
    else if (u.points !== undefined && u.points !== expected)
      issues.push(
        `${u.points} pts in the list, the datasheet says ${expected} pts for ${n} model${n === 1 ? '' : 's'}${
          nth > 1 && M.laterPrices(ds).length ? ` as unit #${nth} of this kind` : ''
        }${enhPoints ? ` with ${enhPoints} pts of enhancements` : ''}.`,
      );

    const counts = modelCounts(u, ds);
    for (const [name, k] of Object.entries(counts)) {
      if (!M.profile(ds, name) && (u.models || []).length) issues.push(`"${name}" isn't a model on this datasheet.`);
      const c = M.models(ds).find(x => M.same(x.profile, name));
      if (c && (k < c.min || k > c.max))
        issues.push(`${k} ${name}: the datasheet allows ${c.min === c.max ? c.min : `${c.min}–${c.max}`}.`);
    }
    for (const g of Object.keys(carried(u)))
      if (!M.knowsGear(ds, g)) issues.push(`"${g}" isn't on the datasheet's weapons or wargear.`);
    (ds.options || []).forEach(o => {
      const ofType = o.profile ? Object.entries(counts).find(([k]) => M.same(k, o.profile)) : null;
      const limit = M.optionLimit(o, n, ofType ? ofType[1] : n);
      const taken = optionTaken(o, ds, u);
      if (taken > limit) issues.push(`Option taken ${taken}× but allowed ${limit}× (${o.summary})`);
      if (o.unique)
        (o.choices || []).forEach(c => {
          const n = optionTaken({ ...o, choices: [c] }, ds, u);
          if (n > 1) issues.push(`${M.choiceText(c)} taken ${n}×, but each choice only once (${o.summary})`);
        });
    });
    if ((u.enhancements || []).length && !isCharacter(ds)) issues.push('Enhancements go on Characters only.');
    if (u.warlord && !isCharacter(ds)) issues.push('The warlord should be a Character.');
    return { issues, expected };
  }

  function check(list, { army, datasheets } = {}) {
    const issues = [];
    // The chosen detachments and their enhancements (for enhancement points and checks below).
    const dets = (list.detachments || []).map(d => {
      const found = army && (army.detachments || []).find(x => M.same(x.name, d.name));
      if (army && !found && (army.detachments || []).length) issues.push(`Detachment "${d.name}" isn't in ${army.name}'s rules.`);
      return found;
    });
    const known = dets.filter(Boolean).flatMap(d => d.enhancements);
    const enhPoints = u =>
      (u.enhancements || []).reduce((t, e) => t + ((known.find(k => M.same(k.name, e)) || {}).points || 0), 0);
    const seen = new Map(); // copies of each datasheet so far, for prices that rise from the Nth unit
    const units = (list.units || []).map(u => {
      const ds = findDatasheet(u.name, datasheets);
      const ep = enhPoints(u);
      const nth = ds ? (seen.get(ds) || 0) + 1 : 1;
      if (ds) seen.set(ds, nth);
      if (!ds)
        return { unit: u, ds: null, expected: null, enhancementPoints: ep, carried: carried(u), issues: ['No datasheet typed in yet.'] };
      return { unit: u, ds, nth, carried: carried(u), enhancementPoints: ep, ...checkUnit(u, ds, ep, nth) };
    });

    // Points: the list's own total, and the battle size.
    const total = (list.units || []).reduce((t, u) => t + (u.points || 0), 0);
    const limit = list.battleSize && list.battleSize.points;
    if (list.points && list.points !== total) issues.push(`Units add up to ${total} pts; the list says ${list.points}.`);
    if (limit && total > limit) issues.push(`${total} pts is over the ${list.battleSize.name} limit of ${limit}.`);

    // Warlord.
    const lords = (list.units || []).filter(u => u.warlord).length;
    if (lords !== 1) issues.push(lords ? `${lords} warlords; pick one.` : 'No warlord picked.');

    // Enhancements: once each, and from the chosen detachment.
    const enh = (list.units || []).flatMap(u => u.enhancements || []);
    const twice = enh.filter((e, i) => enh.findIndex(x => M.same(x, e)) !== i);
    if (twice.length) issues.push(`Enhancement taken more than once: ${[...new Set(twice)].join(', ')}.`);
    if (dets.some(Boolean))
      for (const e of new Set(enh))
        if (!known.some(k => M.same(k.name, e))) issues.push(`"${e}" isn't an enhancement of the chosen detachment.`);

    // Leaders join units they can lead.
    const groups = {};
    (list.units || []).forEach((u, i) => u.group !== null && u.group !== undefined && (groups[u.group] = groups[u.group] || []).push(i));
    for (const idx of Object.values(groups)) {
      const leaders = idx.filter(i => list.units[i].attached && list.units[i].attached.role === 'leader');
      const body = idx.filter(i => !leaders.includes(i));
      for (const li of leaders) {
        const ds = units[li].ds;
        const can = (ds && ds.leader && ds.leader.canLead) || [];
        if (ds && body.length && !body.some(b => can.some(c => M.same(c, list.units[b].name))))
          units[li].issues.push(`Can't lead ${body.map(b => list.units[b].name).join(', ')} (datasheet: ${can.join(', ') || 'none'}).`);
      }
    }
    return { total, limit: limit || null, units, issues };
  }

  const api = { check, checkUnit, carried, findDatasheet, modelCounts, optionTaken };
  if (node) module.exports = api;
  else root.ListCheck = api;
})(this);
