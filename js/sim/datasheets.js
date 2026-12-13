/**
 * Datasheet library and army building for the simulator.
 *
 * The library (data/datasheets/, format in docs/datasheet-format.md) holds stats typed in by hand.
 * buildArmy() turns an army list (docs/army-list-format.md) into simulator units: one unit per
 * fielded group (a leader joins their bodyguard), each model with its own profile, wounds and
 * weapons. Anything it can't find is reported, never guessed.
 *
 * Shared by browser, worker and Node (global `SimData`). Loading files is left to the caller
 * (fetch in the browser, fs in Node) so this file stays pure.
 */
(function (root) {
  'use strict';

  const ListGWApp =
    typeof module === 'object' && module.exports ? require('../list-gwapp.js') : root.ListGWApp;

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

  /**
   * Weapon keywords → flags the combat code reads. Unknown keywords are kept in `other`.
   * Supported: Lethal Hits, Sustained Hits N, Devastating Wounds, Twin-linked, Torrent, Blast,
   * Rapid Fire N, Heavy, Melta N, Anti-<keyword> N+, Pistol, Assault, Indirect Fire, Ignores Cover.
   */
  function weaponFlags(keywords) {
    const f = { anti: [], other: [] };
    for (const raw of keywords || []) {
      const k = norm(raw);
      let m;
      if (k === 'lethal hits') f.lethal = true;
      else if ((m = k.match(/^sustained hits (d?\d+)$/))) f.sustained = m[1];
      else if (k === 'devastating wounds') f.devastating = true;
      else if (k === 'twin-linked') f.twin = true;
      else if (k === 'torrent') f.torrent = true;
      else if (k === 'blast') f.blast = true;
      else if ((m = k.match(/^rapid fire (d?\d+)$/))) f.rapid = m[1];
      else if (k === 'heavy') f.heavy = true;
      else if ((m = k.match(/^melta (d?\d+)$/))) f.melta = m[1];
      else if ((m = k.match(/^anti-(.+?) (\d)\+$/))) f.anti.push({ keyword: m[1], on: +m[2] });
      else if (k === 'pistol') f.pistol = true;
      else if (k === 'assault') f.assault = true;
      else if (k === 'indirect fire') f.indirect = true;
      else if (k === 'ignores cover') f.ignoresCover = true;
      else f.other.push(raw);
    }
    return f;
  }

  /**
   * Build the library object from index.json and the datasheet files.
   * `files` maps "faction-slug/file.json" → parsed JSON.
   */
  function makeLibrary(index, files) {
    const lib = { factions: {} };
    for (const [slug, fac] of Object.entries(index.factions || {})) {
      const units = (fac.units || []).map(f => files[`${slug}/${f}`]).filter(Boolean);
      lib.factions[slug] = {
        slug,
        name: fac.name,
        aliases: fac.aliases || [],
        fictional: !!fac.fictional,
        units,
      };
    }
    return lib;
  }

  /** Browser / worker: fetch index.json and every datasheet it lists. `base` ends with a slash. */
  async function loadLibrary(base = 'data/datasheets/') {
    const get = async p => {
      const r = await fetch(base + p, { cache: 'no-cache' });
      if (!r.ok) throw new Error(`${base + p} (${r.status})`);
      return r.json();
    };
    const index = await get('index.json');
    const files = {};
    await Promise.all(
      Object.entries(index.factions || {}).flatMap(([slug, fac]) =>
        (fac.units || []).map(async f => {
          files[`${slug}/${f}`] = await get(`${slug}/${f}`);
        }),
      ),
    );
    return makeLibrary(index, files);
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
  const findWeapon = (ds, name) => (ds.weapons || []).find(w => loose(w.name) === loose(name)) || null;
  const isOtherWargear = (ds, name) => (ds.wargear || []).some(w => loose(w) === loose(name));

  /** A weapon ready for combat: numbers plus parsed keyword flags. */
  const prepWeapon = w => ({
    name: w.name,
    type: w.type,
    range: w.range || 0,
    A: w.A,
    skill: w.skill,
    S: w.S,
    AP: w.AP || 0,
    D: w.D,
    flags: weaponFlags(w.keywords),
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
  function entryModels(ds, entry, warnings) {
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
        const w = findWeapon(ds, item.name);
        if (!w) {
          if (!isOtherWargear(ds, item.name))
            warnings.push(`${entry.name}: "${item.name}" isn't in the datasheet; ignored.`);
          continue;
        }
        // Weapons every model carries go to all of them; special weapons go to a few, spread out.
        for (let k = 0; k < item.count; k++) {
          const m = models[start + ((offset + k) % row.count)];
          m.weapons.push(prepWeapon(w));
        }
        if (item.count < row.count) offset += item.count;
      }
    }
    return models;
  }

  /** Short token label from a unit name: "Legion Captain + Shield Wardens" → "LCS". */
  function labelFor(name, taken) {
    const words = String(name)
      .split(/[^A-Za-z0-9]+/)
      .filter(w => w && !/^(of|the|with|and)$/i.test(w));
    let base =
      words
        .map(w => w[0].toUpperCase())
        .join('')
        .slice(0, 4) || 'U';
    let label = base,
      n = 2;
    while (taken.has(label)) label = base + n++;
    taken.add(label);
    return label;
  }

  /** Token radius in inches: a rough footprint from model count and size. */
  function footprint(models) {
    if (models.length === 1) return Math.min(3, 1 + models[0].profile.W / 8);
    return Math.max(1.2, Math.min(4, 0.75 * Math.sqrt(models.length) + 0.6));
  }

  /**
   * Turn an army list into simulator units for `side` ("a" | "b").
   * Returns { units, missing: [names without a datasheet], warnings }.
   * `groups` (optional) overrides how entries are fielded: [[index, …], …] (from a game's unit links).
   */
  function buildArmy(lib, list, side, groups) {
    const warnings = [],
      missing = [];
    const faction = findFaction(lib, list.faction);
    if (!faction) return { units: [], missing: [`faction "${list.faction}"`], warnings };
    const fielded = groups
      ? groups.map(ix => ({ units: ix.map(i => list.units[i]), indexes: ix }))
      : ListGWApp.fielded(list).map(f => ({
          units: f.units,
          indexes: f.units.map(u => list.units.indexOf(u)),
        }));
    const taken = new Set(),
      units = [];
    for (const f of fielded) {
      const models = [],
        kw = new Set(),
        names = [];
      let pts = 0,
        fnp = null,
        ok = true;
      for (const entry of f.units) {
        const ds = findDatasheet(faction, entry.name);
        if (!ds) {
          missing.push(entry.name);
          ok = false;
          continue;
        }
        const ms = entryModels(ds, entry, warnings);
        const leader =
          !!(entry.attached && entry.attached.role === 'leader') ||
          (f.units.length > 1 && (ds.keywords || []).includes('Character'));
        ms.forEach(m => {
          m.leader = leader;
        });
        models.push(...ms);
        (ds.keywords || []).forEach(k => kw.add(k));
        for (const a of ds.abilities || [])
          for (const e of a.effects || []) if (e.type === 'fnp') fnp = Math.min(fnp || 7, e.value);
        ds.profiles.forEach(p => {
          if (p.fnp) fnp = Math.min(fnp || 7, p.fnp);
        });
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
        label: labelFor(name, taken),
        pts,
        entries: f.indexes,
        kw,
        fnp,
        models,
        r: footprint(models),
        startW: models.reduce((n, m) => n + m.w, 0),
        startM: models.length,
      });
    }
    return { units, missing: [...new Set(missing)], warnings };
  }

  const api = { makeLibrary, loadLibrary, findFaction, findDatasheet, buildArmy, weaponFlags, norm };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.SimData = api;
})(this);
