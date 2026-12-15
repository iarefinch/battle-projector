/**
 * List order: the order units are shown in an army list.
 *
 *   ListOrder.rank(entries)        -> number (lower first) for a fielded group [{ unit, ds }]
 *   ListOrder.label(entries)       -> 'Supreme Commander' | 'Warlord' | ''
 *   ListOrder.key(entries, seen)   -> a stable key for a group ("Typhus+Poxwalkers", "Poxwalkers#2")
 *   ListOrder.sort(groups, saved)  -> groups (each { entries, ... }) in the default order, or in the saved
 *                                     order of keys where the player has rearranged them
 *
 * Default order: Supreme Commander, Warlord, characters leading a unit, characters on their own,
 * Battleline, transports, vehicles and monsters, everything else. Ties keep the list's own order.
 * Pure: no page access, so it is tested in tests/list-check.test.js.
 */
(function (root) {
  'use strict';

  const kws = ds => ((ds && ds.keywords) || []).map(k => String(k).toLowerCase());
  const has = (ds, k) => kws(ds).includes(k);
  const supreme = e => !!(e.ds && (e.ds.abilities || []).some(a => /^supreme commander$/i.test(a.name)));

  function rank(entries) {
    if (entries.some(supreme)) return 0;
    if (entries.some(e => e.unit && e.unit.warlord)) return 1;
    const character = entries.some(e => has(e.ds, 'character'));
    if (character) return entries.length > 1 ? 2 : 3;
    const all = k => entries.some(e => has(e.ds, k));
    if (all('battleline')) return 4;
    if (all('dedicated transport') || all('transport')) return 5;
    if (all('vehicle') || all('monster')) return 6;
    return 7;
  }

  const label = entries => (entries.some(supreme) ? 'Supreme Commander' : entries.some(e => e.unit && e.unit.warlord) ? 'Warlord' : '');

  /** Unit names joined, plus "#n" for the 2nd, 3rd … group with the same names. `seen` counts per list. */
  function key(entries, seen) {
    const base = entries.map(e => e.unit.name).join('+');
    const n = (seen[base] = (seen[base] || 0) + 1);
    return n > 1 ? `${base}#${n}` : base;
  }

  function sort(groups, saved) {
    const seen = {};
    const items = groups.map((g, i) => ({ g, i, k: key(g.entries, seen), r: rank(g.entries) }));
    items.forEach(x => (x.g.key = x.k));
    const at = new Map((saved || []).map((k, i) => [k, i]));
    if (saved && saved.length)
      // Saved order first; groups added since go after, in default order.
      return items
        .sort((a, b) => (at.has(a.k) ? at.get(a.k) : 1e6 + a.r * 1e3 + a.i) - (at.has(b.k) ? at.get(b.k) : 1e6 + b.r * 1e3 + b.i))
        .map(x => x.g);
    return items.sort((a, b) => a.r - b.r || a.i - b.i).map(x => x.g);
  }

  const api = { rank, label, key, sort };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.ListOrder = api;
})(this);
