/**
 * Battlefield areas the missions talk about (Chapter Approved, 11th edition):
 *
 *   territory       the half of the battlefield holding a side's deployment zone (split by the line through the
 *                   centre, square to the line between the two zones' centres, so diagonal deployments work)
 *   No Man's Land   anywhere outside both deployment zones
 *   quarters        the four quarters around the centre
 *   objective roles home (inside or nearest a side's zone), central (at the centre), expansion (the rest),
 *                   each with the side whose territory it lies in. A board's objectives can set `role` and
 *                   `side` themselves; names such as "Your home" / "His expansion" are read too.
 *
 *   SimAreas.of(board) -> { roles: [{ role, side }], territory(p), inZone(side, p), noMansLand(p), quarter(p),
 *                           centre, homeOf(side) }   (worked out once per board and cached on it)
 *
 * Pure geometry; shared by browser, worker and Node (global `SimAreas`).
 */
(function (root) {
  'use strict';

  const node = typeof module === 'object' && module.exports;
  const SimGeo = node ? require('./geometry.js') : root.SimGeo;
  const SIDES = ['a', 'b'];

  const centroid = P => ({ x: P.reduce((s, p) => s + p[0], 0) / P.length, y: P.reduce((s, p) => s + p[1], 0) / P.length });

  function build(board) {
    const centre = { x: board.w / 2, y: board.h / 2 };
    const zones = board.zones || {};
    const zc = Object.fromEntries(SIDES.map(s => [s, zones[s] ? centroid(zones[s]) : { x: s === 'a' ? 0 : board.w, y: centre.y }]));
    // Territory: which side of the line through the centre, square to zone a → zone b.
    const ax = zc.b.x - zc.a.x,
      ay = zc.b.y - zc.a.y;
    const territory = p => ((p.x - centre.x) * ax + (p.y - centre.y) * ay <= 0 ? 'a' : 'b');
    const inZone = (side, p) => !!zones[side] && SimGeo.inside(p, zones[side]);
    const noMansLand = p => !SIDES.some(s => inZone(s, p));
    const quarter = p => (p.x < centre.x ? 0 : 1) + (p.y < centre.y ? 0 : 2);

    const objs = board.objectives || [];
    const fromName = o => {
      const n = String(o.name || '').toLowerCase();
      const role = /home/.test(n) ? 'home' : /central|centre|center/.test(n) ? 'central' : /expansion/.test(n) ? 'expansion' : null;
      return role;
    };
    // Home: one per side, the objective in (or nearest) its zone, unless the board names them.
    const home = {};
    for (const s of SIDES) {
      const named = objs.findIndex(o => o.role === 'home' && o.side === s);
      if (named >= 0) home[s] = named;
    }
    for (const s of SIDES) {
      if (home[s] !== undefined) continue;
      const byName = objs.findIndex(o => fromName(o) === 'home' && territory(o) === s);
      if (byName >= 0) {
        home[s] = byName;
        continue;
      }
      const inside = objs.map((o, i) => i).filter(i => inZone(s, objs[i]));
      const pool = inside.length ? inside : objs.map((o, i) => i);
      home[s] = pool.reduce((b, i) => (SimGeo.dist(objs[i], zc[s]) < SimGeo.dist(objs[b], zc[s]) ? i : b), pool[0]);
    }
    const roles = objs.map((o, i) => {
      if (home.a === i) return { role: 'home', side: 'a' };
      if (home.b === i) return { role: 'home', side: 'b' };
      const named = o.role || fromName(o);
      const central = named === 'central' || (!named && SimGeo.dist(o, centre) <= 7);
      return { role: central ? 'central' : 'expansion', side: territory(o) };
    });
    return { roles, territory, inZone, noMansLand, quarter, centre, homeOf: s => home[s] };
  }

  function of(board) {
    if (!board.__areas) Object.defineProperty(board, '__areas', { value: build(board), enumerable: false });
    return board.__areas;
  }

  const api = { of };
  if (node) module.exports = api;
  else root.SimAreas = api;
})(this);
