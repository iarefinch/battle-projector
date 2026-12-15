/**
 * Building an army list in the project's shape (docs/army-list-format.md), shared by the readers in
 * js/import/: an empty list, an empty unit, gear rows that add up, and the battle size for a limit.
 *
 * Shared by browser and Node (global `ListParts`). No DOM.
 */
(function (root) {
  'use strict';

  const SIZES = [
    ['Combat Patrol', 500],
    ['Incursion', 1000],
    ['Strike Force', 2000],
    ['Onslaught', 3000],
  ];

  const list = source => ({
    source,
    name: '',
    points: null,
    faction: '',
    detachments: [],
    forceDisposition: '',
    battleSize: null,
    units: [],
    app: null,
    warnings: [],
  });

  const unit = (name, points) => ({
    name,
    points,
    section: '',
    group: null,
    attached: null,
    warlord: false,
    enhancements: [],
    models: [],
    wargear: [],
    modelCount: 0,
  });

  /** Add gear to a row, adding to the count when it's already there. */
  function addGear(row, name, count = 1) {
    const have = row.find(g => g.name.toLowerCase() === name.toLowerCase());
    if (have) have.count += count;
    else row.push({ count, name });
  }

  /** The smallest battle size that fits a points limit. */
  function battleSize(points) {
    const s = SIZES.find(([, max]) => points <= max);
    return s ? { name: s[0], points: s[1] } : null;
  }

  /** Last step of every reader: model counts, total, and a warning when the points don't add up. */
  function finish(l) {
    for (const u of l.units) u.modelCount = u.models.reduce((n, m) => n + m.count, 0) || u.modelCount || 1;
    const sum = l.units.reduce((n, u) => n + (u.points || 0), 0);
    if (l.points === null) l.points = sum;
    else if (sum !== l.points)
      l.warnings.push(`Unit points add up to ${sum}, but the list says ${l.points}.`);
    if (!l.battleSize) l.battleSize = battleSize(l.points);
    if (!l.faction) l.warnings.push('No faction found.');
    if (!l.detachments.length) l.warnings.push('No detachment found.');
    return l;
  }

  const api = { list, unit, addGear, battleSize, finish };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.ListParts = api;
})(this);
