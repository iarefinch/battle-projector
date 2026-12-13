/**
 * Dictionary: armies, detachments, enhancements and stratagems, core stratagems, universal rules and a
 * glossary, all in our own reworded shorthand (data/dictionary/, data/rules.json).
 *
 * This module is pure: it doesn't fetch. `build(parts)` turns loaded files into a searchable book;
 * `load(getJson, base, factionIds?)` is a small helper that loads the files with whatever `getJson`
 * the caller passes (fetch in the browser, fs in Node). `check(...)` validates the files.
 *
 * Shared by browser and Node (global `Dictionary`).
 */
(function (root) {
  'use strict';

  /** "Emperor's Children" -> "emperors-children" (matches the file names). */
  const slug = s =>
    String(s || '')
      .toLowerCase()
      .replace(/['’]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '');

  /** Name used for matching: case, apostrophes and punctuation ignored. */
  const key = s => slug(s).replace(/-/g, ' ');

  /** Longest effect text we allow: shorthand should be short (and never a copy of the rules). */
  const MAX_WORDS = 70;
  const words = s => String(s || '').split(/\s+/).filter(Boolean).length;

  /**
   * Turn loaded files into a book of entries.
   * parts: { index, core, glossary, rules, factions: { id: factionFile } }
   * Every entry: { kind, id, name, text, cp?, faction?, factionName?, detachment?, ref }
   * kind: 'core-stratagem' | 'stratagem' | 'enhancement' | 'detachment-rule' | 'army-rule' | 'rule' | 'term'
   */
  function build(parts) {
    const entries = [];
    const add = e => entries.push(e);
    for (const s of (parts.core && parts.core.stratagems) || [])
      add({ kind: 'core-stratagem', id: s.id, name: s.name, cp: s.cp, text: s.effect, ref: s });
    for (const t of (parts.glossary && parts.glossary.terms) || [])
      add({ kind: 'term', id: t.id, name: t.term, text: t.short, ref: t });
    for (const r of (parts.rules && parts.rules.rules) || [])
      add({ kind: 'rule', id: r.id, name: r.name, text: r.summary, short: r.shorthand, ref: r });
    for (const f of Object.values(parts.factions || {})) {
      const base = { faction: f.id, factionName: f.name };
      for (const r of f.armyRules || [])
        add({ ...base, kind: 'army-rule', id: `${f.id}/${slug(r.name)}`, name: r.name, text: r.effect, ref: r });
      for (const d of f.detachments || []) {
        const det = { ...base, detachment: d.name };
        add({ ...det, kind: 'detachment-rule', id: `${f.id}/${d.id}`, name: d.rule.name, text: d.rule.effect, ref: d });
        for (const e of d.enhancements)
          add({ ...det, kind: 'enhancement', id: `${f.id}/${d.id}/${slug(e.name)}`, name: e.name, pts: e.points, text: e.effect, ref: e });
        for (const s of d.stratagems)
          add({ ...det, kind: 'stratagem', id: `${f.id}/${d.id}/${slug(s.name)}`, name: s.name, cp: s.cp, text: s.effect, ref: s });
      }
    }
    const byName = new Map();
    for (const e of entries) {
      const k = key(e.name);
      if (!byName.has(k)) byName.set(k, []);
      byName.get(k).push(e);
    }

    /**
     * Find an entry by name. Prefers, in order: the given detachment, then faction, then core and
     * universal entries. Also matches a name followed by extra text ("Crushing Impact (5 MW)").
     */
    function find(name, { faction, detachment, kinds } = {}) {
      const want = key(name);
      let found = byName.get(want);
      if (!found) {
        // "Mortarion's ability (5 mortal wounds)" -> try the leading words, longest first.
        const w = want.split(' ');
        for (let n = w.length - 1; n >= 1 && !found; n--) found = byName.get(w.slice(0, n).join(' '));
      }
      if (!found) return null;
      const ok = found.filter(e => !kinds || kinds.includes(e.kind));
      const fid = faction ? slug(faction) : null;
      const score = e =>
        (detachment && e.detachment === detachment ? 4 : 0) +
        (fid && e.faction === fid ? 2 : 0) +
        (!e.faction ? 1 : 0) -
        (fid && e.faction && e.faction !== fid ? 10 : 0);
      const best = ok.sort((a, b) => score(b) - score(a))[0];
      return best && score(best) >= 0 ? best : null;
    }

    /** Free-text search over names and texts; returns entries ranked name-first. */
    function search(q, { kind, faction } = {}) {
      const k = key(q);
      return entries
        .filter(e => (!kind || e.kind === kind) && (!faction || e.faction === faction))
        .map(e => ({ e, s: !k ? 1 : key(e.name).includes(k) ? 2 : key(e.text).includes(k) ? 1 : 0 }))
        .filter(x => x.s)
        .sort((a, b) => b.s - a.s || a.e.name.localeCompare(b.e.name))
        .map(x => x.e);
    }

    /** A faction file by id or name. */
    const faction = idOrName => (parts.factions || {})[slug(idOrName)] || null;

    /** A detachment of a faction by name. */
    const detachment = (fac, name) => {
      const f = faction(fac);
      return (f && f.detachments.find(d => key(d.name) === key(name))) || null;
    };

    return { entries, find, search, faction, detachment, index: parts.index, parts };
  }

  /**
   * Load the dictionary files. getJson(path) returns a promise of parsed JSON.
   * factionIds: only these factions (ids or names); default all that have a file.
   */
  async function load(getJson, base = 'data/', factionIds) {
    const index = await getJson(base + 'dictionary/index.json');
    const want = factionIds && new Set(factionIds.map(slug));
    const files = index.factions.filter(f => f.file && (!want || want.has(f.id)));
    const [core, glossary, rules, ...facs] = await Promise.all([
      getJson(base + 'dictionary/' + index.files.coreStratagems),
      getJson(base + 'dictionary/' + index.files.glossary),
      getJson(base + 'rules.json'),
      ...files.map(f => getJson(base + 'dictionary/' + f.file)),
    ]);
    const factions = {};
    facs.forEach(f => (factions[f.id] = f));
    return build({ index, core, glossary, rules, factions });
  }

  /**
   * Check the dictionary files. Returns { errors, notes } (arrays of strings).
   * Errors: missing fields, bad numbers, over-long text. Notes: entries flagged "check".
   */
  function check({ index, core, glossary, factions }) {
    const errors = [],
      notes = [];
    const need = (v, where) => {
      if (v === undefined || v === null || v === '') errors.push(`${where}: missing`);
    };
    const text = (v, where) => {
      need(v, where);
      if (words(v) > MAX_WORDS) errors.push(`${where}: ${words(v)} words; keep shorthand under ${MAX_WORDS}`);
    };
    const cp = (v, where) => {
      const ok = Number.isInteger(v) ? v >= 0 && v <= 4 : /^[0-4] or [0-4]$/.test(String(v));
      if (!ok)
        errors.push(`${where}: CP should be 0-4`);
    };
    const strat = (s, where) => {
      need(s.name, `${where}.name`);
      cp(s.cp, `${where}.cp`);
      for (const f of ['phase', 'turn', 'when', 'target']) need(s[f], `${where}.${f}`);
      if (s.turn && !['yours', "opponent's", 'either'].includes(s.turn))
        errors.push(`${where}.turn: yours, opponent's or either`);
      text(s.effect, `${where}.effect`);
      if (s.check) notes.push(`${where}: "${s.name}" marked to check`);
    };
    (core.stratagems || []).forEach((s, i) => strat(s, `core-stratagems[${i}]`));
    (glossary.terms || []).forEach((t, i) => {
      need(t.term, `glossary[${i}].term`);
      text(t.short, `glossary[${i}].short`);
    });
    for (const f of Object.values(factions)) {
      const at = `factions/${f.id}`;
      need(f.name, `${at}.name`);
      need(f.source && f.source.checked, `${at}.source.checked`);
      (f.armyRules || []).forEach((r, i) => text(r.effect, `${at}.armyRules[${i}]`));
      const ids = new Set();
      f.detachments.forEach((d, i) => {
        const dw = `${at}.detachments[${i}] (${d.name})`;
        if (ids.has(d.id)) errors.push(`${dw}: duplicate id`);
        ids.add(d.id);
        if (d.id !== slug(d.name)) errors.push(`${dw}: id should be "${slug(d.name)}"`);
        if (!(Number.isInteger(d.dp) && d.dp >= 1 && d.dp <= 3)) errors.push(`${dw}.dp: 1-3`);
        need(d.rule && d.rule.name, `${dw}.rule.name`);
        text(d.rule && d.rule.effect, `${dw}.rule.effect`);
        d.enhancements.forEach((e, j) => {
          need(e.name, `${dw}.enhancements[${j}].name`);
          if (!(Number.isInteger(e.points) && e.points >= 0)) errors.push(`${dw}.enhancements[${j}].points`);
          text(e.effect, `${dw}.enhancements[${j}].effect`);
          if (e.check) notes.push(`${dw}: enhancement "${e.name}" marked to check`);
        });
        d.stratagems.forEach((s, j) => strat(s, `${dw}.stratagems[${j}]`));
      });
      const listed = index.factions.find(x => x.id === f.id);
      if (!listed || listed.file !== `factions/${f.id}.json`) errors.push(`${at}: not listed in index.json`);
    }
    return { errors, notes };
  }

  const api = { build, load, check, slug, key, MAX_WORDS };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.Dictionary = api;
})(this);
