/**
 * What a datasheet allows: unit sizes and their points, each model's default wargear and the wargear
 * options with their limits (docs/datasheet-format.md: composition, loadout, options). Pure helpers
 * shared by the checks (js/datasheet-check.js), the datasheet card, the list checks (js/list-check.js)
 * and the list builder, so they all read a datasheet the same way.
 *
 * Shared by browser and Node (global `DatasheetModel`).
 */
(function (root) {
  'use strict';

  const key = s =>
    String(s || '')
      .toLowerCase()
      .replace(/[’']/g, '')
      .replace(/[^a-z0-9]+/g, ' ')
      .trim();
  const same = (a, b) => key(a) === key(b);

  /** Model types and how many of each a unit can have: [{ profile, min, max }]. */
  const models = ds => (ds.composition && ds.composition.models) || [];

  /**
   * Unit sizes with their points, smallest first: [{ models, points }]. Some units cost more from
   * their Nth copy in a list: entries with `from: N` are those prices, left out here (see pointsFor).
   */
  const sizes = ds =>
    ((ds.composition && ds.composition.points) || [])
      .filter(p => !p.from || p.from <= 1)
      .sort((a, b) => a.models - b.models);

  /** The higher prices for later copies: [{ models, points, from }], by `from` then size. */
  const laterPrices = ds =>
    ((ds.composition && ds.composition.points) || [])
      .filter(p => p.from > 1)
      .sort((a, b) => a.from - b.from || a.models - b.models);

  /** Smallest and largest model count the composition allows ({min, max}), or null without one. */
  function range(ds) {
    const m = models(ds);
    if (!m.length) return null;
    return { min: m.reduce((t, x) => t + x.min, 0), max: m.reduce((t, x) => t + x.max, 0) };
  }

  /**
   * Points for a unit of n models, as the nth copy of this datasheet in the list (default the first),
   * or null if that size isn't listed.
   */
  function pointsFor(ds, n, nth = 1) {
    const s = ((ds.composition && ds.composition.points) || [])
      .filter(x => x.models === n && (x.from || 1) <= nth)
      .sort((a, b) => (b.from || 1) - (a.from || 1))[0];
    return s ? s.points : null;
  }

  /**
   * A weapon's gear name: weapons with several profiles are written "Manreaper – strike" /
   * "Manreaper – sweep" and carried as one piece of gear, "Manreaper".
   */
  const base = name => String(name || '').split(/\s+[–—-]\s+/)[0].trim();

  /** Every gear name the datasheet knows (each multi-profile weapon once) plus other wargear. */
  const gearNames = ds => [...new Set((ds.weapons || []).map(w => base(w.name)))].concat(ds.wargear || []);

  /** The weapon profiles a gear name stands for: the exact weapon, or every profile of it. */
  const profilesOf = (ds, gear) => {
    const exact = (ds.weapons || []).filter(w => same(w.name, gear) || (w.aliases || []).some(a => same(a, gear)));
    return exact.length ? exact : (ds.weapons || []).filter(w => same(base(w.name), gear));
  };

  /** Is this a known piece of gear for the datasheet? (case and punctuation ignored) */
  const knowsGear = (ds, name) => gearNames(ds).some(g => same(g, name)) || profilesOf(ds, name).length > 0;

  /**
   * The profile a model name refers to, or null. Matches the name, the profile's aliases, and list
   * names with the kit added ("Plague Marine w/ plasma gun" → Plague Marine), as New Recruit writes them.
   */
  const profile = (ds, name) => {
    const plain = String(name || '').split(/\s+w\/\s+/i)[0];
    const hit = n => (ds.profiles || []).find(p => same(p.name, n) || (p.aliases || []).some(a => same(a, n)));
    return hit(name) || hit(plain) || null;
  };

  /** Default gear for a model type (loadout), [] if none recorded. */
  const loadout = (ds, profileName) =>
    ((ds.loadout || []).find(l => same(l.profile, profileName)) || { gear: [] }).gear;

  /**
   * The bySize limit for a unit of n models: the entry for that size, else the nearest smaller listed
   * size, else 0. null when the option has no bySize.
   */
  function bySizeLimit(opt, n) {
    if (!opt.bySize) return null;
    const sizes = Object.keys(opt.bySize)
      .map(Number)
      .filter(k => k <= n)
      .sort((a, b) => b - a);
    return sizes.length ? opt.bySize[sizes[0]] : 0;
  }

  /**
   * How many times an option can be taken in a unit with `unitModels` models (and `ofType` models of
   * the option's model type): `bySize` → the limit set for that unit size; `per` N → one per full N
   * models; `max` N → at most N; none → every model of that type. Several → the smallest.
   */
  function optionLimit(opt, unitModels, ofType = unitModels) {
    let n = ofType;
    const sized = bySizeLimit(opt, unitModels);
    if (sized !== null) n = Math.min(n, sized);
    if (opt.per) n = Math.min(n, Math.floor(unitModels / opt.per));
    if (opt.max) n = Math.min(n, opt.max);
    return Math.max(0, n);
  }

  /** The option's limit in plain words: "1 per 5 models", "up to 2", "1 / 2 / 3 at 5 / 7 / 10 models", "any". */
  function limitText(opt) {
    const parts = [];
    if (opt.bySize) {
      const k = Object.keys(opt.bySize)
        .map(Number)
        .sort((a, b) => a - b);
      parts.push(`${k.map(x => opt.bySize[x]).join(' / ')} at ${k.join(' / ')} models`);
    }
    if (opt.per) parts.push(`1 per ${opt.per} models`);
    if (opt.max) parts.push(`up to ${opt.max}`);
    const text = parts.join(', ') || 'any number';
    return opt.unique ? `${text}, each choice once` : text;
  }

  /** A gear choice as text: ["Plasma gun", "Power fist"] → "Plasma gun + Power fist". */
  const choiceText = c => (c || []).join(' + ');

  const blank = v => v === undefined || v === null || v === '';
  const STATS = ['M', 'T', 'Sv', 'W', 'Ld', 'OC'];
  const isTorrent = w => (w.keywords || []).some(k => /^torrent$/i.test(String(k).trim()));

  /**
   * The numbers a datasheet still needs before it can be used in a game, in words:
   * ["Infractor: T", "Duelling sabre: A", …]. Empty when every stat line and weapon is complete.
   */
  function gaps(ds) {
    const out = [];
    (ds.profiles || []).forEach(p =>
      STATS.forEach(k => {
        if (blank(p[k])) out.push(`${p.name || 'model'}: ${k}`);
      }),
    );
    (ds.weapons || []).forEach(w => {
      const miss = label => out.push(`${w.name || 'weapon'}: ${label}`);
      if (blank(w.type)) miss('ranged or melee');
      if (w.type === 'ranged' && blank(w.range)) miss('range');
      if (blank(w.A)) miss('A');
      if (blank(w.skill) && !isTorrent(w)) miss('BS/WS');
      for (const k of ['S', 'AP', 'D']) if (blank(w[k])) miss(k);
    });
    return out;
  }

  /**
   * Mark what's unfinished before saving: `draft: true` while numbers are missing, and `todo: true`
   * on abilities with no summary in our own words yet. Both marks go once the blanks are filled.
   */
  function withStatus(ds) {
    const out = { ...ds };
    if (gaps(out).length) out.draft = true;
    else delete out.draft;
    if (out.abilities)
      out.abilities = out.abilities.map(a => {
        const { todo, ...rest } = a;
        return rest.name && !String(rest.summary || '').trim() ? { ...rest, summary: '', todo: true } : rest;
      });
    return out;
  }

  const api = {
    STATS,
    blank,
    gaps,
    withStatus,
    isTorrent,
    key,
    same,
    models,
    sizes,
    laterPrices,
    range,
    pointsFor,
    base,
    gearNames,
    profilesOf,
    knowsGear,
    profile,
    loadout,
    bySizeLimit,
    optionLimit,
    limitText,
    choiceText,
  };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.DatasheetModel = api;
})(this);
