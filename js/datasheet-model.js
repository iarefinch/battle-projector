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

  /** Unit sizes with their points, smallest first: [{ models, points }]. */
  const sizes = ds =>
    ((ds.composition && ds.composition.points) || []).slice().sort((a, b) => a.models - b.models);

  /** Smallest and largest model count the composition allows ({min, max}), or null without one. */
  function range(ds) {
    const m = models(ds);
    if (!m.length) return null;
    return { min: m.reduce((t, x) => t + x.min, 0), max: m.reduce((t, x) => t + x.max, 0) };
  }

  /** Points for a unit of n models, or null if that size isn't listed. */
  function pointsFor(ds, n) {
    const s = sizes(ds).find(x => x.models === n);
    return s ? s.points : null;
  }

  /** Every gear name the datasheet knows: weapons and other wargear. */
  const gearNames = ds => [...(ds.weapons || []).map(w => w.name), ...(ds.wargear || [])];

  /** Is this a known piece of gear for the datasheet? (case and punctuation ignored) */
  const knowsGear = (ds, name) => gearNames(ds).some(g => same(g, name));

  /** The profile a model name refers to (exact, then by name), or null. */
  const profile = (ds, name) => (ds.profiles || []).find(p => same(p.name, name)) || null;

  /** Default gear for a model type (loadout), [] if none recorded. */
  const loadout = (ds, profileName) =>
    ((ds.loadout || []).find(l => same(l.profile, profileName)) || { gear: [] }).gear;

  /**
   * How many times an option can be taken in a unit with `unitModels` models (and `ofType` models of
   * the option's model type): `per` N → one per full N models; `max` N → at most N; neither → every
   * model of that type. Both → the smaller.
   */
  function optionLimit(opt, unitModels, ofType = unitModels) {
    let n = ofType;
    if (opt.per) n = Math.min(n, Math.floor(unitModels / opt.per));
    if (opt.max) n = Math.min(n, opt.max);
    return Math.max(0, n);
  }

  /** The option's limit in plain words: "1 per 5 models", "up to 2", "any". */
  function limitText(opt) {
    const parts = [];
    if (opt.per) parts.push(`1 per ${opt.per} models`);
    if (opt.max) parts.push(`up to ${opt.max}`);
    return parts.join(', ') || 'any number';
  }

  /** A gear choice as text: ["Plasma gun", "Power fist"] → "Plasma gun + Power fist". */
  const choiceText = c => (c || []).join(' + ');

  const api = { key, same, models, sizes, range, pointsFor, gearNames, knowsGear, profile, loadout, optionLimit, limitText, choiceText };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.DatasheetModel = api;
})(this);
