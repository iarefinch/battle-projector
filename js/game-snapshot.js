/**
 * Game snapshots: the rules as they were when a game was played.
 *
 * Datasheets, points and rules change (GW updates them every few months). A replay should keep
 * showing what was true on the day, so each side of a saved game can carry a copy of what its army
 * list used, in `sides.<side>.snapshot` (docs/game-format.md):
 *
 *   { taken: "2026-12-15", datasheets: [datasheet…], army: { name, armyRules, detachments }, rules: [rule…] }
 *
 *   GameSnapshot.take({ list, datasheets, army, catalogue, date }) -> snapshot (copies, nothing shared)
 *   GameSnapshot.add(game, { datasheetsFor, armyFor, catalogue, date, force }) -> sides snapshotted
 *       datasheetsFor(faction) / armyFor(faction) give the current library's data for an army
 *   GameSnapshot.fromLibrary(game, L) -> the same from a library loaded by js/library.js, dated today
 *   GameSnapshot.datasheet(snapshot, name) -> the snapshot's datasheet for a list entry, or null
 *   GameSnapshot.catalogue(snapshot) -> { rules } in the catalogue's own shape, for js/rules.js
 *
 * The list itself is already in `sides.<side>.list`, with the points paid on the day.
 * Pure (no page access); shared by the replay viewer, the simulator and tools/snapshot.js.
 */
(function (root) {
  'use strict';

  const node = typeof module === 'object' && module.exports;
  const ListCheck = node ? require('./list-check.js') : root.ListCheck;
  const Rules = node ? require('./rules.js') : root.Rules;
  const M = node ? require('./datasheet-model.js') : root.DatasheetModel;
  const copy = x => JSON.parse(JSON.stringify(x));

  /** Every rule a datasheet mentions: weapon keywords, unit rules, rules abilities give or grant. */
  function ruleTexts(ds) {
    return [
      ...(ds.weapons || []).flatMap(w => w.keywords || []),
      ...(ds.rules || []),
      ...(ds.abilities || []).flatMap(a => [...(a.rules || []), ...(a.grants || []).flatMap(g => [...(g.rules || []), ...(g.unitRules || [])])]),
    ];
  }

  function take({ list, datasheets, army, catalogue, date }) {
    const used = [];
    for (const u of (list && list.units) || []) {
      const ds = ListCheck.findDatasheet(u.name, datasheets);
      if (ds && !used.includes(ds)) used.push(ds);
    }
    const picked = new Set((list.detachments || []).map(d => d.name));
    const dets = ((army && army.detachments) || []).filter(d => [...picked].some(n => M.same(n, d.name)));
    const ids = new Set();
    for (const t of used.flatMap(ruleTexts)) {
      const r = Rules.parse(t, catalogue);
      if (r.id) ids.add(r.id);
    }
    // Enhancement grants can name rules too.
    for (const e of dets.flatMap(d => d.enhancements || []))
      for (const g of e.grants || []) for (const t of [...(g.rules || []), ...(g.unitRules || [])]) {
        const r = Rules.parse(t, catalogue);
        if (r.id) ids.add(r.id);
      }
    return copy({
      taken: date,
      datasheets: used.map(({ source, notes, ...ds }) => ds),
      army: army ? { name: army.name, armyRules: army.armyRules || [], detachments: dets } : null,
      rules: [...ids].map(id => Rules.byId(catalogue, id)).filter(Boolean),
    });
  }

  /** Snapshot every side that has a list and no snapshot yet (or all of them with force). */
  function add(game, { datasheetsFor, armyFor, catalogue, date, force = false }) {
    const done = [];
    for (const s of ['a', 'b']) {
      const side = game.sides && game.sides[s];
      if (!side || !side.list || (side.snapshot && !force)) continue;
      const faction = side.list.faction || side.faction;
      const datasheets = datasheetsFor(faction) || [];
      if (!datasheets.length) continue; // nothing typed in for this army yet: try again later
      side.snapshot = take({ list: side.list, datasheets, army: armyFor(faction), catalogue, date });
      done.push(s);
    }
    return done;
  }

  /**
   * Snapshot from a library loaded by js/library.js (the browser: replay viewer, simulator), dated today.
   * L.factions: { slug: { meta: army.json, units: { file: datasheet } } }, L.rules: the catalogue.
   */
  function fromLibrary(game, L) {
    const army = faction => Object.values(L.factions || {}).find(f => f.meta && M.same(f.meta.name, faction)) || null;
    return add(game, {
      datasheetsFor: x => Object.values((army(x) || {}).units || {}),
      armyFor: x => (army(x) || {}).meta,
      catalogue: L.rules,
      date: new Date().toISOString().slice(0, 10),
    });
  }

  const datasheet = (snap, name) => (snap ? ListCheck.findDatasheet(name, snap.datasheets || []) : null);
  const catalogue = snap => ({ rules: (snap && snap.rules) || [] });

  const api = { take, add, fromLibrary, datasheet, catalogue };
  if (node) module.exports = api;
  else root.GameSnapshot = api;
})(this);
