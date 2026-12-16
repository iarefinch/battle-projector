/**
 * Checks for datasheets and army files (docs/datasheet-format.md), shared by the Armies page,
 * the Rules and Armies pages and tools/armies.js, so the browser and the checker agree.
 *
 *   DatasheetCheck.datasheet(ds, catalogue) → { errors: [...], notes: [...] }
 *
 * A datasheet marked `draft` may leave numbers blank: they're one note, not errors (it can be saved, but
 * the simulator won't use it until they're filled in).
 *
 * Errors stop a datasheet from working; notes point out rules the catalogue doesn't know or the
 * simulator doesn't apply yet. Global `DatasheetCheck` in the browser. No DOM.
 */
(function (root) {
  'use strict';

  const node = typeof module === 'object' && module.exports;
  const SimRng = node ? require('./sim/rng.js') : root.SimRng;
  const Rules = node ? require('./rules.js') : root.Rules;
  const M = node ? require('./datasheet-model.js') : root.DatasheetModel;
  const Grants = node ? require('./grants.js') : root.Grants;

  const STATS = M.STATS;
  const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

  /** Notes for a list of rule texts: unknown to the catalogue, or known but not simulated. */
  function ruleNotes(texts, catalogue, where, wantKind) {
    const notes = [];
    for (const t of texts || []) {
      const r = Rules.parse(t, catalogue);
      if (!r.id) {
        notes.push(`${where}: "${t}" isn't in the rules catalogue (add it on the Rules page)`);
        continue;
      }
      const rule = Rules.byId(catalogue, r.id);
      if (wantKind && rule.appliesTo !== wantKind) notes.push(`${where}: "${t}" is a ${rule.appliesTo} rule`);
      if (rule.sim !== 'yes')
        notes.push(
          `${where}: "${t}" is recorded; the simulator ${rule.sim === 'partial' ? 'applies it in part' : "doesn't apply it yet"}`,
        );
    }
    return notes;
  }

  function datasheet(ds, catalogue) {
    const errors = [],
      notes = [];
    const need = (cond, msg) => {
      if (!cond) errors.push(msg);
    };
    need(ds && typeof ds === 'object', 'not a datasheet');
    if (!ds || typeof ds !== 'object') return { errors, notes };
    // Blank numbers are fine while the datasheet is marked as a draft.
    const open = v => ds.draft && M.blank(v);
    const left = ds.draft ? M.gaps(ds) : [];
    if (left.length)
      notes.push(
        `unfinished: ${left.length} number${left.length === 1 ? '' : 's'} still to fill in (${left.slice(0, 6).join(', ')}${left.length > 6 ? '…' : ''})`,
      );
    const [fac, unit] = String(ds.id || '').split('/');
    need(
      SLUG.test(fac || '') && SLUG.test(unit || ''),
      'id should be "faction-slug/unit-slug" (lowercase, dashes)',
    );
    need(ds.name, 'name missing');
    // Token label for replays and simulations (js/unit-labels.js); without one, initials are used.
    need(ds.abbr === undefined || /^[A-Z0-9]{2,4}$/.test(ds.abbr), 'abbr (label) should be 2–4 capital letters or digits');
    need(Array.isArray(ds.profiles) && ds.profiles.length, 'needs at least one profile (model stat line)');
    (ds.profiles || []).forEach((p, i) => {
      const where = `profile ${p.name || i + 1}`;
      need(p.name, `${where}: name missing`);
      STATS.forEach(k => need(open(p[k]) || Number.isFinite(p[k]), `${where}: ${k} should be a number`));
      if (p.inv !== undefined && p.inv !== null)
        need(p.inv >= 2 && p.inv <= 6, `${where}: invulnerable save should be 2–6`);
    });
    (ds.weapons || []).forEach((w, i) => {
      const where = `weapon ${w.name || i + 1}`;
      need(w.name, `${where}: name missing`);
      need(open(w.type) || w.type === 'ranged' || w.type === 'melee', `${where}: type should be ranged or melee`);
      if (w.type === 'ranged') need(open(w.range) || w.range > 0, `${where}: ranged weapons need a range`);
      for (const k of ['A', 'D']) {
        if (open(w[k])) continue;
        try {
          SimRng.parse(w[k]);
        } catch (e) {
          errors.push(`${where}: ${k} "${w[k]}" should be a number or dice such as D6+1`);
        }
      }
      // Torrent weapons hit automatically, so they may have no BS (written "N/A" on datasheets).
      if (!open(w.skill) && !(M.isTorrent(w) && M.blank(w.skill)))
        need(w.skill >= 2 && w.skill <= 6, `${where}: BS/WS should be 2–6`);
      need(open(w.S) || Number.isFinite(w.S), `${where}: S should be a number`);
      need(Number.isFinite(w.AP || 0) && (w.AP || 0) <= 0, `${where}: AP should be 0 or negative`);
      notes.push(...ruleNotes(w.keywords, catalogue, where, 'weapon'));
    });
    notes.push(...ruleNotes(ds.rules, catalogue, 'unit rules', 'unit'));
    (ds.abilities || []).forEach((a, i) => {
      const where = `ability ${a.name || i + 1}`;
      need(a.name, `${where}: name missing`);
      if (a.todo && !a.summary) notes.push(`${where}: still to write up in your own words`);
      else need(a.summary, `${where}: needs a short summary in your own words`);
      notes.push(...ruleNotes(a.rules, catalogue, where));
      // Choices or dice results shown as a table: { intro, rows: [{ key, effect }] }.
      if (a.table) {
        need((a.table.rows || []).length, `${where}: table needs rows`);
        (a.table.rows || []).forEach((x, k) => need(x.key && x.effect, `${where}: table row ${k + 1} needs "key" and "effect"`));
      }
    });
    composition(ds, errors, notes);
    // What abilities give to the unit, its leader or bodyguard (js/grants.js).
    (ds.abilities || []).forEach(a => {
      if (!a.grants) return;
      if (Grants) errors.push(...Grants.check(a.grants, `ability ${a.name}`));
      a.grants.forEach(g =>
        [...(g.rules || []), ...(g.unitRules || [])].forEach(t => {
          if (catalogue && !Rules.parse(t, catalogue).id) notes.push(`ability ${a.name}: grants "${t}", which isn't in the rules catalogue`);
        }),
      );
    });
    return { errors, notes };
  }

  const posInt = v => Number.isInteger(v) && v > 0;

  /** Unit sizes and points, default wargear and wargear options (all optional, but checked if there). */
  function composition(ds, errors, notes) {
    const hasProfile = n => !!M.profile(ds, n);
    const c = ds.composition;
    if (!c) {
      notes.push('no unit sizes or points yet: army lists can\'t check this unit\'s points');
    } else {
      (c.models || []).forEach((m, i) => {
        const where = `composition model ${m.profile || i + 1}`;
        if (!hasProfile(m.profile)) errors.push(`${where}: no model profile called "${m.profile}"`);
        if (!(Number.isInteger(m.min) && m.min >= 0 && posInt(m.max) && m.min <= m.max))
          errors.push(`${where}: min and max should be whole numbers, min ≤ max`);
      });
      const r = M.range(ds);
      if (!(c.points || []).length) errors.push('composition: needs at least one unit size with its points');
      (c.points || []).forEach((p, i) => {
        const where = `unit size ${p.models || i + 1}`;
        if (!posInt(p.models)) errors.push(`${where}: models should be a whole number`);
        if (!(Number.isInteger(p.points) && p.points >= 0)) errors.push(`${where}: points should be a whole number`);
        if (r && posInt(p.models) && (p.models < r.min || p.models > r.max))
          errors.push(`${where}: the models allow ${r.min}–${r.max} in a unit`);
      });
      const n = (c.points || []).map(p => `${p.models}@${p.from || 1}`);
      if (new Set(n).size !== n.length) errors.push('composition: the same unit size is listed twice');
      (c.points || []).forEach(p => {
        if (p.from !== undefined && !(Number.isInteger(p.from) && p.from >= 2))
          errors.push(`unit size ${p.models}: "from" should be 2 or more (the price from that copy of the unit)`);
        if (p.from && !M.sizes(ds).some(s => s.models === p.models))
          errors.push(`unit size ${p.models}: has a price from copy ${p.from} but no normal price`);
      });
    }
    (ds.loadout || []).forEach((l, i) => {
      const where = `default wargear ${l.profile || i + 1}`;
      if (!hasProfile(l.profile)) errors.push(`${where}: no model profile called "${l.profile}"`);
      (l.gear || []).forEach(g => {
        if (!M.knowsGear(ds, g)) errors.push(`${where}: "${g}" isn't one of the unit's weapons or wargear`);
      });
    });
    (ds.options || []).forEach((o, i) => {
      const where = `option ${i + 1}`;
      if (!o.summary) errors.push(`${where}: needs a short summary in your own words`);
      if (o.profile && !hasProfile(o.profile)) errors.push(`${where}: no model profile called "${o.profile}"`);
      if (!(o.choices || []).length) errors.push(`${where}: needs at least one choice`);
      [...(o.replace || []), ...(o.choices || []).flat()].forEach(g => {
        if (!M.knowsGear(ds, g)) errors.push(`${where}: "${g}" isn't one of the unit's weapons or wargear`);
      });
      for (const k of ['per', 'max'])
        if (o[k] !== undefined && o[k] !== null && !posInt(o[k])) errors.push(`${where}: ${k} should be a whole number`);
      if (o.bySize) {
        const listed = M.sizes(ds).map(s => s.models);
        for (const [size, n] of Object.entries(o.bySize)) {
          if (!(Number.isInteger(n) && n >= 0)) errors.push(`${where}: the limit at ${size} models should be a whole number`);
          if (listed.length && !listed.includes(Number(size)))
            errors.push(`${where}: ${size} models isn't one of the unit sizes (${listed.join(', ')})`);
        }
      }
    });
  }

  /** An army file's basics (army.json: id, name). Its rules and detachments: Dictionary.checkArmy. */
  function faction(f) {
    const errors = [];
    if (!f || !SLUG.test(f.id || '')) errors.push('id should be lowercase with dashes, e.g. death-guard');
    if (!f || !f.name) errors.push('name missing');
    return { errors, notes: [] };
  }

  /** The rules catalogue. */
  function catalogue(c) {
    const errors = [],
      seen = new Set();
    for (const r of (c && c.rules) || []) {
      const where = `rule ${r.name || r.id || '?'}`;
      if (!r.id || !SLUG.test(r.id)) errors.push(`${where}: id should be lowercase with dashes`);
      if (seen.has(r.id)) errors.push(`${where}: id "${r.id}" is used twice`);
      seen.add(r.id);
      if (!r.name) errors.push(`${where}: name missing`);
      if (!r.pattern) errors.push(`${where}: pattern missing`);
      if (r.appliesTo !== 'weapon' && r.appliesTo !== 'unit')
        errors.push(`${where}: applies to should be weapon or unit`);
      if (!r.summary) errors.push(`${where}: needs a summary in your own words`);
      if (r.param === 'number' && !/\{n\}/.test(r.pattern || ''))
        errors.push(`${where}: pattern needs {n} for its value`);
      if (r.param === 'roll' && !/\{n\}\+/.test(r.pattern || ''))
        errors.push(`${where}: pattern needs {n}+ for its roll`);
      if (r.param === 'keyword+roll' && !/\{k\}.*\{n\}/.test(r.pattern || ''))
        errors.push(`${where}: pattern needs {k} and {n}`);
    }
    return { errors, notes: [] };
  }

  const api = { datasheet, faction, catalogue, SLUG };
  if (node) module.exports = api;
  else root.DatasheetCheck = api;
})(this);
