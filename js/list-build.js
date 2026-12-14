/**
 * Building army list units from datasheets (the logic behind js/list-builder.js, no DOM): a unit of
 * a chosen size with its default wargear and the options taken, in the same shape a 40k app export
 * gives (docs/army-list-format.md), so built and imported lists work the same everywhere.
 *
 *   ListBuild.unit(ds, { size, options: [{ n, choice }], enhancements, warlord, enhancementPoints })
 *   ListBuild.fromUnit(u, ds)        the builder settings behind an existing (e.g. imported) unit
 *   ListBuild.regroup(units, leads, datasheets)   set groups, attached roles and sections from
 *                                    leads: { leaderIndex: bodyguardIndex }
 *
 * Shared by browser and Node (global `ListBuild`).
 */
(function (root) {
  'use strict';

  const node = typeof module === 'object' && module.exports;
  const M = node ? require('./datasheet-model.js') : root.DatasheetModel;
  const Check = node ? require('./list-check.js') : root.ListCheck;

  /** How many of each model type for a unit of `size` models: minimums first, then the roomiest type. */
  function split(ds, size) {
    const types = M.models(ds);
    if (!types.length) return [{ profile: ((ds.profiles || [])[0] || { name: ds.name }).name, count: size }];
    const out = types.map(t => ({ profile: t.profile, count: t.min, room: t.max - t.min }));
    let left = size - out.reduce((t, x) => t + x.count, 0);
    for (const x of out.slice().sort((a, b) => b.room - a.room)) {
      const add = Math.max(0, Math.min(x.room, left));
      x.count += add;
      left -= add;
    }
    return out.filter(x => x.count > 0).map(({ profile, count }) => ({ profile, count }));
  }

  /** Gear counts for one model type: its default loadout times the models, then the options taken. */
  function gearFor(ds, profile, count, taken) {
    const gear = new Map();
    const add = (name, n) => gear.set(name, (gear.get(name) || 0) + n);
    M.loadout(ds, profile).forEach(g => add(g, count));
    for (const t of taken) {
      for (const r of t.option.replace || []) {
        const have = [...gear.keys()].find(g => M.same(g, r));
        if (have) gear.set(have, Math.max(0, gear.get(have) - t.n));
      }
      for (const g of t.option.choices[t.choice] || []) add(g, t.n);
    }
    return [...gear].filter(([, n]) => n > 0).map(([name, n]) => ({ count: n, name }));
  }

  /** The smallest listed size, or the composition's minimum. */
  const defaultSize = ds => (M.sizes(ds)[0] || {}).models || (M.range(ds) || {}).min || 1;

  /**
   * A list unit from a datasheet and builder settings. Options are clamped to their limits; the
   * points are the size's points plus enhancement points (as the 40k app counts them).
   */
  function unit(ds, { size, options = [], enhancements = [], warlord = false, enhancementPoints = 0 } = {}) {
    const n = size || defaultSize(ds);
    const types = split(ds, n);
    const bigType = types.slice().sort((a, b) => b.count - a.count)[0];
    const chosen = (ds.options || []).map((o, i) => {
      const s = options[i] || {};
      const ofType = o.profile ? (types.find(t => M.same(t.profile, o.profile)) || { count: 0 }).count : n;
      const max = M.optionLimit(o, n, ofType);
      return { option: o, n: Math.max(0, Math.min(max, s.n || 0)), choice: Math.min(s.choice || 0, (o.choices || []).length - 1), max };
    });
    const rows = types.map(t => ({
      count: t.count,
      name: t.profile,
      wargear: gearFor(
        ds,
        t.profile,
        t.count,
        chosen.filter(c => c.n && (c.option.profile ? M.same(c.option.profile, t.profile) : t === bigType)),
      ),
    }));
    const single = n === 1 && rows.length === 1;
    const base = M.pointsFor(ds, n);
    return {
      name: ds.name,
      points: (base || 0) + enhancementPoints,
      section: '',
      group: null,
      attached: null,
      warlord: !!warlord,
      enhancements: enhancements.slice(),
      modelCount: n,
      models: single ? [] : rows,
      wargear: single ? rows[0].wargear : [],
      build: { size: n, options: chosen.map(c => ({ n: c.n, choice: c.choice })) },
    };
  }

  /** Builder settings for a unit that wasn't built here (an import): its size and the options it took. */
  function fromUnit(u, ds) {
    if (u.build) return u.build;
    return {
      size: u.modelCount || 1,
      options: (ds.options || []).map(o => {
        const per = (o.choices || []).map(c => Check.optionTaken({ ...o, choices: [c] }, ds, u));
        const best = per.indexOf(Math.max(0, ...per));
        return { n: per.reduce((a, b) => a + b, 0), choice: Math.max(0, best) };
      }),
    };
  }

  const has = (ds, k) => !!ds && (ds.keywords || []).some(x => M.same(x, k));

  /**
   * Groups, attached roles and the export's section headings, from who leads whom.
   * leads: { leaderIndex: bodyguardIndex }. Units are changed in place.
   */
  function regroup(units, leads, datasheets) {
    units.forEach(u => {
      u.group = null;
      u.attached = null;
    });
    let g = 0;
    for (const [li, bi] of Object.entries(leads)) {
      const L = units[+li],
        B = units[+bi];
      if (!L || !B || L === B) continue;
      if (B.group === null) {
        B.group = ++g;
        B.attached = { role: 'bodyguard', note: null };
      }
      L.group = B.group;
      L.attached = { role: 'leader', note: null };
    }
    units.forEach(u => {
      const ds = Check.findDatasheet(u.name, datasheets);
      u.section =
        u.group !== null ? 'ATTACHED UNITS' : has(ds, 'Character') ? 'CHARACTERS' : has(ds, 'Battleline') ? 'BATTLELINE' : 'OTHER DATASHEETS';
    });
    return units;
  }

  /** Who leads whom in an existing list: { leaderIndex: bodyguardIndex }. */
  function leadsOf(units) {
    const out = {};
    units.forEach((u, i) => {
      if (!(u.attached && u.attached.role === 'leader')) return;
      const b = units.findIndex(x => x !== u && x.group === u.group && !(x.attached && x.attached.role === 'leader'));
      if (b >= 0) out[i] = b;
    });
    return out;
  }

  const api = { unit, fromUnit, regroup, leadsOf, split, defaultSize };
  if (node) module.exports = api;
  else root.ListBuild = api;
})(this);
