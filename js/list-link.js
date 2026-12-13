/**
 * Links a game's units (the tokens on the board) to entries in that side's army list.
 *
 * A game unit can be one list entry or several fielded together (a leader joined to a unit on the
 * table, even if the export grouped them differently). The link is stored on the game unit as
 * `list: [index, …]`, indexes into `sides.<side>.list.units` (docs/game-format.md).
 *
 * suggest() matches by name, needs every part of the unit's name ("Typhus + 10 Poxwalkers") covered
 * and the points to add up exactly. Identical list entries (two Infractors squads) are assigned in
 * list order; swap them by hand if the wargear says otherwise. Shared by the viewer (global `ListLink`) and Node tools.
 */
(function (root) {
  'use strict';

  const STOP = new Set(['of', 'the', 'with', 'and', 'a', 'an', 'on', 'in', 'x']);

  /** "Lord Exultant + Infractors (A)" → ["lord", "exultant", "infractor"] (plurals folded). */
  function tokens(s) {
    return String(s)
      .toLowerCase()
      .normalize('NFKD')
      .replace(/[̀-ͯ]/g, '')
      .split(/[^a-z0-9]+/)
      .filter(t => t && !STOP.has(t) && !/^\d+$/.test(t))
      .map(t => (t.length > 3 && t.endsWith('s') ? t.slice(0, -1) : t));
  }

  /** Does list entry `name` plausibly appear in game unit `unitName`? At least half its words must. */
  function nameMatches(name, unitName) {
    const want = tokens(name),
      have = new Set(tokens(unitName));
    if (!want.length) return false;
    const hits = want.filter(t => have.has(t)).length;
    return hits / want.length >= 0.5;
  }

  /** All subsets of `items` (up to `max` long) — lists are small, so this stays cheap. */
  function subsets(items, max) {
    const out = [];
    (function walk(start, cur) {
      if (cur.length) out.push(cur.slice());
      if (cur.length === max) return;
      for (let i = start; i < items.length; i++) {
        cur.push(items[i]);
        walk(i + 1, cur);
        cur.pop();
      }
    })(0, []);
    return out;
  }

  /**
   * Suggest links for one side. Returns { links: { unitId: [index…] }, unmatched: [unitId…], unused: [index…] }.
   * Every game unit gets the subset of name-matching list entries whose points add up to its points;
   * a backtracking search makes sure no list entry is used twice.
   */
  function suggest(game, side) {
    const list = game.sides[side] && game.sides[side].list;
    const units = game.units.filter(u => u.side === side);
    if (!list || !list.units) return { links: {}, unmatched: units.map(u => u.id), unused: [] };

    // Options per game unit: subsets of name-matching entries with the right points total that cover
    // every part of its name ("Lord Exultant + Infractors (A)" needs one of each, not two Lord Exultants).
    const options = units.map(u => {
      const parts = String(u.name).split('+');
      const covers = (i, part) => nameMatches(list.units[i].name, part);
      const cands = list.units.map((e, i) => (parts.some(p => covers(i, p)) ? i : -1)).filter(i => i >= 0);
      const opts = subsets(cands, 4).filter(
        s =>
          s.reduce((n, i) => n + list.units[i].points, 0) === u.pts &&
          parts.every(p => s.some(i => covers(i, p))),
      );
      opts.sort((x, y) => y.length - x.length); // prefer explaining more of the name
      return { u, opts };
    });
    // Units with fewest options first: the search settles the clear cases before the ambiguous ones.
    options.sort((x, y) => x.opts.length - y.opts.length);

    let best = { links: {}, count: -1 };
    const used = new Set(),
      links = {};
    (function search(k, count) {
      if (k === options.length) {
        if (count > best.count) best = { links: { ...links }, count };
        return;
      }
      const { u, opts } = options[k];
      for (const s of opts) {
        if (s.some(i => used.has(i))) continue;
        s.forEach(i => used.add(i));
        links[u.id] = s;
        search(k + 1, count + 1);
        s.forEach(i => used.delete(i));
        delete links[u.id];
        if (best.count === options.length) return; // everything matched: stop early
      }
      search(k + 1, count); // leave this unit unlinked
    })(0, 0);

    const usedAll = new Set(Object.values(best.links).flat());
    return {
      links: best.links,
      unmatched: units.filter(u => !best.links[u.id]).map(u => u.id),
      unused: list.units.map((_, i) => i).filter(i => !usedAll.has(i)),
    };
  }

  /** The list entries a game unit is linked to (empty when not linked). */
  function entries(game, unit) {
    const list = game.sides[unit.side] && game.sides[unit.side].list;
    return list && Array.isArray(unit.list) ? unit.list.map(i => list.units[i]).filter(Boolean) : [];
  }

  const api = { suggest, entries, nameMatches, tokens };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.ListLink = api;
})(this);
