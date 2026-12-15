/**
 * Loads the armies (data/armies/: army.json + unit datasheets per army) and the weapon and unit
 * rules catalogue (data/rules/rules.json) in the browser, in three layers:
 *   1. the repo's files (data/),
 *   2. shared edits saved on the save service (when it's there, js/api.js), for everyone,
 *   3. this browser's unsaved changes (js/drafts.js).
 *
 *   const L = await Library.load();
 *   L.rules        the rules catalogue as it stands after the layers
 *   L.repoRules    the repo's catalogue (for "undo my changes")
 *   L.factions     { slug: { meta: army.json, units: { file: datasheet }, lists: { 'lists/<id>.json': list },
 *                  fromRepo: Set(file) } }
 *                  (armies without an army.json yet get a stand-in meta from the index)
 *   L.index, L.files   the shapes SimData.makeLibrary expects
 *   L.state(path)  'draft' (this browser) | 'shared' (on the server, not yet in the repo) | null
 */
const Library = (() => {
  'use strict';

  const ROOT = 'data/';
  const DS = `${ROOT}armies/`;
  const RULES = `${ROOT}rules/rules.json`;
  const META = 'army.json';
  const pathOf = (slug, file) => `${DS}${slug}/${file}`;
  const PATH = /^data\/armies\/([a-z0-9-]+)\/((?:lists\/)?[^/]+\.json)$/;
  const LISTS = 'lists/';
  const blank = () => ({ meta: null, units: {}, lists: {}, fromRepo: new Set() });

  async function getJSON(u) {
    const r = await fetch(u, { cache: 'no-cache' });
    if (!r.ok) throw new Error(`${u} (${r.status})`);
    return r.json();
  }

  /** Lay one layer of changes ({ files, deleted }) over the factions. */
  function overlay(factions, layer) {
    for (const [path, json] of Object.entries(layer.files || {})) {
      const m = path.match(PATH);
      if (!m) continue;
      const [, slug, file] = m;
      const f = (factions[slug] = factions[slug] || blank());
      if (file === META) f.meta = json;
      else if (file.startsWith(LISTS)) f.lists[file] = json;
      else f.units[file] = json;
    }
    for (const path of layer.deleted || []) {
      const m = path.match(PATH);
      if (!m || !factions[m[1]]) continue;
      if (m[2] === META) delete factions[m[1]];
      else if (m[2].startsWith(LISTS)) delete factions[m[1]].lists[m[2]];
      else delete factions[m[1]].units[m[2]];
    }
  }

  async function load() {
    const [index, repoRules] = await Promise.all([getJSON(`${DS}index.json`), getJSON(RULES)]);
    const factions = {};

    // 1. Repo files.
    await Promise.all(
      Object.entries(index.factions || {}).map(async ([slug, fac]) => {
        const f = (factions[slug] = blank());
        const standIn = {
          id: slug,
          name: fac.name,
          group: fac.group,
          aliases: fac.aliases || [],
          armyRules: [],
          detachments: [],
        };
        if (fac.army) {
          f.meta = await getJSON(pathOf(slug, META)).catch(() => standIn);
          f.fromRepo.add(META);
        } else f.meta = standIn;
        await Promise.all(
          (fac.units || []).map(async file => {
            f.units[file] = await getJSON(pathOf(slug, file));
            f.fromRepo.add(file);
          }),
        );
        await Promise.all(
          (fac.lists || []).map(async file => {
            f.lists[LISTS + file] = await getJSON(pathOf(slug, LISTS + file));
            f.fromRepo.add(LISTS + file);
          }),
        );
      }),
    );

    // 2. Shared edits on the save service, then 3. this browser's changes on top.
    let server = { files: {}, deleted: [], updated: {} };
    if (typeof Api !== 'undefined' && (await Api.status()).available) {
      server = await Api.changes.all().catch(() => server);
    }
    const drafts = Drafts.all();
    overlay(factions, server);
    overlay(factions, drafts);
    const rules = drafts.files[RULES] || (server.files || {})[RULES] || repoRules;

    // Index and flat file map in the shape the simulator and tools use.
    const outIndex = { factions: {} };
    const files = {};
    for (const [slug, f] of Object.entries(factions)) {
      if (!f.meta) continue;
      const unitFiles = Object.keys(f.units).sort();
      outIndex.factions[slug] = {
        name: f.meta.name,
        group: f.meta.group || (f.meta.fictional ? 'Fictional' : ''),
        aliases: f.meta.aliases || [],
        fictional: !!f.meta.fictional,
        units: unitFiles,
      };
      unitFiles.forEach(file => {
        files[`${slug}/${file}`] = f.units[file];
      });
      files[`${slug}/${META}`] = f.meta; // army rules, detachments, enhancements (the simulator applies them)
    }

    const state = path => {
      const d = Drafts.all();
      if (path in d.files || d.deleted.includes(path)) return 'draft';
      if (path in (server.files || {}) || (server.deleted || []).includes(path)) return 'shared';
      return null;
    };
    return { rules, repoRules, factions, index: outIndex, files, server, pathOf, rulesPath: RULES, state };
  }

  return { load, pathOf, META, LISTS };
})();
