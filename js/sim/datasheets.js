/**
 * Datasheet library and army building for the simulator.
 *
 * The library (data/armies/, format in docs/datasheet-format.md) holds stats typed in by hand.
 * buildArmy() turns an army list (docs/army-list-format.md) into simulator units: one unit per
 * fielded group (a leader joins their bodyguard), each model with its own profile, wounds and
 * weapons. Anything it can't find is reported, never guessed.
 *
 * Shared by browser, worker and Node (global `SimData`). Loading files is left to the caller
 * (fetch in the browser, fs in Node) so this file stays pure.
 */
(function (root) {
  'use strict';

  const node = typeof module === 'object' && module.exports;
  const ListGWApp = node ? require('../list-gwapp.js') : root.ListGWApp;
  const Rules = node ? require('../rules.js') : root.Rules;
  const Grants = node ? require('../grants.js') : root.Grants;
  const Model = node ? require('../datasheet-model.js') : root.DatasheetModel;
  const SimEffects = node ? require('./effects.js') : root.SimEffects;
  const UnitLabels = node ? require('../unit-labels.js') : root.UnitLabels;

  /** Lower-case, accents and curly quotes folded, single spaces: for matching names. */
  const norm = s =>
    String(s || '')
      .toLowerCase()
      .normalize('NFKD')
      .replace(/[̀-ͯ]/g, '')
      .replace(/[’']/g, "'")
      .replace(/\s+/g, ' ')
      .trim();
  /** Also fold a trailing plural "s", so "Plaguespurt gauntlets" finds "Plaguespurt gauntlet". */
  const loose = s => norm(s).replace(/s\b/g, '');

  /** Rule ids the simulator applies to weapons, and the flag each sets (true, or the rule's value). */
  const WEAPON_FLAGS = {
    'lethal-hits': 'lethal',
    'sustained-hits': 'sustained',
    'devastating-wounds': 'devastating',
    'twin-linked': 'twin',
    torrent: 'torrent',
    blast: 'blast',
    'blast-x': 'blast',
    'rapid-fire': 'rapid',
    heavy: 'heavy',
    melta: 'melta',
    pistol: 'pistol',
    assault: 'assault',
    'indirect-fire': 'indirect',
    'ignores-cover': 'ignoresCover',
    'close-quarters': 'pistol',
    lance: 'lance',
    'extra-attacks': 'extra',
    hazardous: 'hazardous',
  };

  /**
   * A weapon's keywords → flags the combat code reads, using the rules catalogue (data/rules/rules.json).
   * Rules the simulator doesn't apply, and text the catalogue doesn't know, are kept in `other`.
   */
  function weaponFlags(keywords, catalogue) {
    const f = { anti: [], other: [] };
    for (const raw of keywords || []) {
      const r = Rules.parse(raw, catalogue);
      if (r.id === 'anti') f.anti.push({ keyword: r.keyword, on: r.value });
      else if (WEAPON_FLAGS[r.id]) f[WEAPON_FLAGS[r.id]] = r.value ?? true;
      else f.other.push(raw);
    }
    return f;
  }

  /**
   * Unit rules → unit flags: from the datasheet's `rules`, rules its abilities give it, and unit rules
   * gained from others (`gained`: leaders, bodyguards, enhancements; js/grants.js).
   * Returns { fnp, stealth, loneOperative, fightsFirst, scouts, infiltrators, demise, other: [texts not applied] }.
   */
  function unitFlags(ds, catalogue, gained = []) {
    const out = { fnp: null, stealth: false, loneOperative: false, fightsFirst: false, scouts: 0, infiltrators: false, demise: null, other: [] };
    const texts = [...(ds.rules || []), ...(ds.abilities || []).flatMap(a => a.rules || []), ...gained];
    for (const raw of texts) {
      const r = Rules.parse(raw, catalogue);
      if (r.id === 'feel-no-pain') out.fnp = Math.min(out.fnp || 7, r.value);
      else if (r.id === 'stealth') out.stealth = true;
      else if (r.id === 'lone-operative') out.loneOperative = true;
      else if (r.id === 'fights-first') out.fightsFirst = true;
      else if (r.id === 'scouts') out.scouts = Math.max(out.scouts, parseInt(r.value, 10) || 0);
      else if (r.id === 'infiltrators') out.infiltrators = true;
      else if (r.id === 'deadly-demise') out.demise = r.value;
      else if (r.id !== 'leader') out.other.push(raw);
    }
    return out;
  }

  /**
   * Build the library object from index.json, the datasheet files and the rules catalogue.
   * `files` maps "faction-slug/file.json" → parsed JSON (each army's army.json too, for its rules,
   * detachments and enhancements); `rules` is data/rules/rules.json.
   * Loading is done by js/library.js in the browser and tools/lib/fs-library.js in Node.
   */
  function makeLibrary(index, files, rules) {
    const lib = { factions: {}, rules: rules || { rules: [] } };
    for (const [slug, fac] of Object.entries(index.factions || {})) {
      const units = (fac.units || []).map(f => files[`${slug}/${f}`]).filter(Boolean);
      lib.factions[slug] = {
        slug,
        name: fac.name,
        aliases: fac.aliases || [],
        fictional: !!fac.fictional,
        army: files[`${slug}/army.json`] || null,
        units,
      };
    }
    return lib;
  }

  /** The library faction for a list's faction name (by name or alias), or null. */
  function findFaction(lib, name) {
    const n = norm(name);
    return (
      Object.values(lib.factions).find(f => norm(f.name) === n || f.aliases.some(a => norm(a) === n)) || null
    );
  }

  /** The datasheet for a list entry name within a faction (by name or alias), or null. */
  function findDatasheet(faction, name) {
    const n = norm(name);
    return faction.units.find(d => norm(d.name) === n || (d.aliases || []).some(a => norm(a) === n)) || null;
  }

  const findProfile = (ds, name) => ds.profiles.find(p => loose(p.name) === loose(name)) || ds.profiles[0];
  /** Weapon profiles for a gear name: the exact weapon, or all profiles of "Name – profile" weapons. */
  const baseName = n => String(n || '').split(/\s+[–—-]\s+/)[0];
  const findWeapons = (ds, name) => {
    const exact = (ds.weapons || []).filter(w => loose(w.name) === loose(name));
    return exact.length ? exact : (ds.weapons || []).filter(w => loose(baseName(w.name)) === loose(name));
  };
  const isOtherWargear = (ds, name) => (ds.wargear || []).some(w => loose(w) === loose(name));

  /**
   * A weapon ready for combat: numbers plus keyword flags read through the rules catalogue, with
   * anything others give it (grants: keywords, changed numbers, critical hits on 5+; js/grants.js).
   */
  const prepWeapon = (w, catalogue, grants = []) => {
    const gs = Grants ? Grants.forWeapon(grants, w) : [];
    if (!gs.length) return plainWeapon(w, catalogue);
    const keywords = [...(w.keywords || [])];
    gs.forEach(g => (g.rules || []).forEach(r => keywords.some(k => loose(k) === loose(r)) || keywords.push(r)));
    const mod = (v, k) => {
      const by = gs.reduce((t, g) => t + ((g.mods && g.mods[k]) || 0), 0);
      if (!by) return v;
      return typeof v === 'number' ? v + by : `${v}${by > 0 ? '+' : ''}${by}`;
    };
    const p = plainWeapon({ ...w, keywords, A: mod(w.A, 'A'), S: mod(w.S, 'S'), AP: mod(w.AP || 0, 'AP'), D: mod(w.D, 'D') }, catalogue);
    const crit = Math.min(...gs.map(g => g.crit || 6));
    if (crit < 6) p.flags.critHit = crit;
    return p;
  };
  const plainWeapon = (w, catalogue) => ({
    name: w.name,
    group: baseName(w.name), // profiles of one weapon share a group; a model uses one per attack
    type: w.type,
    range: w.range || 0,
    A: w.A,
    skill: w.skill,
    S: w.S,
    AP: w.AP || 0,
    D: w.D,
    flags: weaponFlags(w.keywords, catalogue),
  });

  /** Rough value of a model's kit, so casualties are taken from the least useful models first. */
  const kitValue = ws =>
    ws.reduce(
      (n, w) =>
        n +
        (typeof w.A === 'number' ? w.A : 3) *
          (w.S || 4) *
          (typeof w.D === 'number' ? w.D : 2) *
          (1 - (w.AP || 0) / 4),
      0,
    );

  /** Models for one list entry, with weapons spread over the models of each row. */
  function entryModels(ds, entry, warnings, catalogue, grants = []) {
    const models = [];
    const rows = entry.models.length
      ? entry.models
      : [{ count: 1, name: ds.profiles[0].name, wargear: entry.wargear }];
    for (const row of rows) {
      const prof = findProfile(ds, row.name);
      const start = models.length;
      for (let i = 0; i < row.count; i++)
        models.push({ name: prof.name, profile: { ...prof }, w: prof.W, weapons: [] });
      let offset = 0;
      for (const item of row.wargear || []) {
        const ws = findWeapons(ds, item.name);
        if (!ws.length) {
          if (!isOtherWargear(ds, item.name))
            warnings.push(`${entry.name}: "${item.name}" isn't in the datasheet; ignored.`);
          continue;
        }
        // Weapons every model carries go to all of them; special weapons go to a few, spread out.
        for (let k = 0; k < item.count; k++) {
          const m = models[start + ((offset + k) % row.count)];
          ws.forEach(w => m.weapons.push(prepWeapon(w, catalogue, grants)));
        }
        if (item.count < row.count) offset += item.count;
      }
    }
    return models;
  }

  /** Token radius in inches: a rough footprint from model count and size. */
  function footprint(models) {
    if (models.length === 1) return Math.min(3, 1 + models[0].profile.W / 8);
    return Math.max(1.2, Math.min(4, 0.75 * Math.sqrt(models.length) + 0.6));
  }

  /**
   * Turn an army list into simulator units for `side` ("a" | "b").
   * Returns { units, missing: [names that can't be played], unfinished: [those of them with a datasheet
   * that still has blank numbers], warnings }.
   * `groups` (optional) overrides how entries are fielded: [[index, …], …] (from a game's unit links).
   */
  function buildArmy(lib, list, side, groups) {
    const warnings = [],
      missing = [],
      unfinished = [];
    const faction = findFaction(lib, list.faction);
    if (!faction) return { units: [], missing: [`faction "${list.faction}"`], unfinished, warnings };
    const fielded = groups
      ? groups.map(ix => ({ units: ix.map(i => list.units[i]), indexes: ix }))
      : ListGWApp.fielded(list).map(f => ({
          units: f.units,
          indexes: f.units.map(u => list.units.indexOf(u)),
        }));
    // The list's detachments as written up in army.json: their enhancements can change units.
    const detachments = ((faction.army && faction.army.detachments) || []).filter(d =>
      (list.detachments || []).some(x => norm(x.name) === norm(d.name)),
    );
    // Army rules, detachment rule and stratagems the simulator applies (js/sim/effects.js); every unit
    // carries the same object, so it survives being copied to the worker.
    const armyFx = SimEffects ? SimEffects.fromArmy(faction.army, list) : null;
    const units = [];
    for (const f of fielded) {
      const models = [],
        kw = new Set(),
        names = [];
      let pts = 0,
        fnp = null,
        ok = true;
      const flagsSeen = []; // unit-rule flags of each datasheet fielded together
      const abilities = []; // abilities the simulator plays (js/sim/abilities.js)
      const attached = f.units.length > 1;
      const sheets = f.units.map(entry => findDatasheet(faction, entry.name));
      // What each part gains while attached, and from its enhancements (js/grants.js).
      const gained = Grants
        ? Grants.forGroup(
            f.units.map((u, k) => ({ unit: u, ds: sheets[k] })),
            { army: faction.army, detachments },
          )
        : f.units.map(() => []);
      for (const [k, entry] of f.units.entries()) {
        const ds = sheets[k];
        // A datasheet with blank numbers is as good as none: never simulate a guess.
        if (!ds || Model.gaps(ds).length) {
          missing.push(entry.name);
          if (ds) unfinished.push(entry.name);
          ok = false;
          continue;
        }
        const ms = entryModels(ds, entry, warnings, lib.rules, gained[k]);
        const leader =
          !!(entry.attached && entry.attached.role === 'leader') ||
          (f.units.length > 1 && (ds.keywords || []).includes('Character'));
        // Unit rules this part gains (Feel No Pain from a bodyguard or an enhancement) apply to its own models.
        // Abilities with a `sim` description, when their conditions hold (leading, carrying the wargear).
        const kit = [...(entry.wargear || []), ...entry.models.flatMap(m => m.wargear || [])];
        const playing = (ds.abilities || []).filter(
          a =>
            a.sim &&
            !(a.sim.whileLeading && !attached) &&
            !(a.sim.leads && !sheets.some((s, i) => i !== k && s && (s.keywords || []).some(x => norm(x) === norm(a.sim.leads)))) &&
            !(a.sim.wargear && !kit.some(g => loose(g.name) === loose(a.sim.wargear))),
        );
        playing.forEach(a => abilities.push({ name: a.name, part: k, sim: a.sim }));
        // Abilities that change this part's own weapons become weapon flags.
        for (const { weapons } of playing.map(a => a.sim).filter(x => x.weapons))
          ms.forEach(m => {
            m.weapons = m.weapons.map(w =>
              !weapons.type || weapons.type === w.type ? { ...w, flags: { ...w.flags, ...weapons.flags } } : w,
            );
          });
        ms.forEach(m => (m.part = k));
        const uf = unitFlags(ds, lib.rules, [
          ...gained[k].flatMap(g => g.unitRules || []),
          ...playing.flatMap(a => a.sim.unitRules || []),
        ]);
        ms.forEach(m => {
          m.leader = leader;
          m.fnp = uf.fnp; // Feel No Pain belongs to the model: a leader's needn't protect the bodyguard
        });
        models.push(...ms);
        (ds.keywords || []).forEach(k => kw.add(k));
        if (uf.fnp) fnp = Math.min(fnp || 7, uf.fnp);
        flagsSeen.push(uf);
        names.push(ds.name);
        pts += entry.points;
      }
      if (!ok || !models.length) continue;
      // Casualty order: bodyguard before leaders, least valuable kit first.
      models.sort((x, y) => x.leader - y.leader || kitValue(x.weapons) - kitValue(y.weapons));
      const name = names.join(' + ');
      units.push({
        id: `${side}${units.length + 1}`,
        side,
        name,
        // From the datasheets' abbreviations (js/unit-labels.js); -A, -B for repeats are added per game.
        label: UnitLabels.base(f.units.map((u, k) => ({ name: u.name, ds: sheets[k] }))),
        pts,
        entries: f.indexes,
        kw,
        fnp,
        // Stealth and Fights First count when every part of the unit has them; Lone Operative only for a unit on its own.
        stealth: flagsSeen.length > 0 && flagsSeen.every(x => x.stealth),
        fightsFirst: flagsSeen.length > 0 && flagsSeen.every(x => x.fightsFirst),
        loneOperative: flagsSeen.length === 1 && flagsSeen[0].loneOperative,
        // Scouts and Infiltrators need every part of the unit to have them.
        scouts: Math.min(...flagsSeen.map(x => x.scouts)),
        infiltrators: flagsSeen.every(x => x.infiltrators),
        demise: flagsSeen.map(x => x.demise).find(Boolean) || null,
        fly: [...kw].some(x => norm(x) === 'fly'),
        abilities,
        models,
        armyFx,
        r: footprint(models),
        startW: models.reduce((n, m) => n + m.w, 0),
        startM: models.length,
      });
    }
    return { units, missing: [...new Set(missing)], unfinished: [...new Set(unfinished)], warnings };
  }

  const api = { makeLibrary, findFaction, findDatasheet, buildArmy, weaponFlags, unitFlags, norm };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.SimData = api;
})(this);
