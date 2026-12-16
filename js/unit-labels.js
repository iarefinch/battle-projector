/**
 * Unit labels: the short tag on a unit's token (MOR, TYP, INF-A), the same in every replay and simulation.
 *
 * Each datasheet sets its own `abbr` (2–4 capital letters or digits, e.g. "MOR" for Mortarion, "PX" for
 * Poxwalkers). A datasheet without one gets the initials of its name ("Foetid Bloat-drone" → "FB").
 *
 * An attached unit (a leader with a bodyguard) takes the leader's abbreviation if the leader is an
 * Epic Hero (Typhus + Poxwalkers → TYP), otherwise the bodyguard's (Lord Exultant + Infractors → INF).
 * When labels repeat in a game they get -A, -B, … in order (INF-A, INF-B), across both sides.
 *
 *   UnitLabels.abbr(ds, name)        -> a datasheet's abbreviation
 *   UnitLabels.base(entries)         -> the label of a fielded unit, entries = [{ name, ds }] (leader first or not)
 *   UnitLabels.assign(bases)         -> final labels for a game's units, in order: repeats get -A, -B, …
 *   UnitLabels.valid(abbr)           -> is it a usable abbreviation?
 *
 * Pure; shared by the replay viewer, the simulator, the Armies page and tools (global `UnitLabels`).
 */
(function (root) {
  'use strict';

  const STOP = /^(of|the|with|and|on|in)$/i;
  const valid = a => /^[A-Z0-9]{2,4}$/.test(String(a || ''));

  /** Initials of a name, at most 4: "Daemon Prince of Nurgle" → "DPN". */
  function initials(name) {
    const words = String(name || '')
      .split(/[^A-Za-z0-9]+/)
      .filter(w => w && !STOP.test(w));
    const out = words.map(w => w[0].toUpperCase()).join('');
    if (out.length >= 2) return out.slice(0, 4);
    const one = (words[0] || 'U').toUpperCase();
    return one.slice(0, 3) || 'U';
  }

  const abbr = (ds, name) => (ds && valid(ds.abbr) ? ds.abbr : initials((ds && ds.name) || name));

  const has = (ds, k) => ((ds && ds.keywords) || []).some(x => String(x).toLowerCase() === k);

  /** The label of a fielded unit: one datasheet, or a leader with the unit they lead. */
  function base(entries) {
    const xs = entries.filter(Boolean);
    if (xs.length === 1) return abbr(xs[0].ds, xs[0].name);
    const leader = xs.find(e => has(e.ds, 'character')) || xs[0];
    const guard = xs.find(e => e !== leader && !has(e.ds, 'character')) || xs.find(e => e !== leader) || leader;
    const pick = has(leader.ds, 'epic hero') ? leader : guard;
    return abbr(pick.ds, pick.name);
  }

  /** Final labels in order: a label used more than once becomes LABEL-A, LABEL-B, … */
  function assign(bases) {
    const count = {};
    bases.forEach(b => (count[b] = (count[b] || 0) + 1));
    const seen = {};
    return bases.map(b => {
      if (count[b] < 2) return b;
      seen[b] = (seen[b] || 0) + 1;
      return `${b}-${String.fromCharCode(64 + seen[b])}`;
    });
  }

  const api = { abbr, base, assign, valid, initials };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.UnitLabels = api;
})(this);
