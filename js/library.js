/**
 * Loads the datasheet library and the rules catalogue in the browser, with this browser's
 * unsaved changes (js/drafts.js) laid over the repo's files.
 *
 *   const L = await Library.load();
 *   L.rules        the rules catalogue (data/rules.json, or its draft)
 *   L.factions     { slug: { meta: _faction.json, units: { file: datasheet }, fromRepo: Set(file) } }
 *   L.index        index.json shape, including drafted factions and units
 *   L.files        { "slug/file.json": datasheet }, as SimData.makeLibrary expects
 *   L.pathOf(slug, file) and L.isDraft(path) for the editors
 */
const Library = (() => {
  'use strict';

  const ROOT = 'data/';
  const DS = `${ROOT}datasheets/`;
  const pathOf = (slug, file) => `${DS}${slug}/${file}`;

  async function getJSON(u) {
    const r = await fetch(u, { cache: 'no-cache' });
    if (!r.ok) throw new Error(`${u} (${r.status})`);
    return r.json();
  }

  async function load() {
    const [index, repoRules] = await Promise.all([getJSON(`${DS}index.json`), getJSON(`${ROOT}rules.json`)]);
    const factions = {};

    // Repo files.
    await Promise.all(
      Object.entries(index.factions || {}).map(async ([slug, fac]) => {
        const f = (factions[slug] = { meta: null, units: {}, fromRepo: new Set() });
        f.meta = await getJSON(pathOf(slug, '_faction.json')).catch(() => ({
          id: slug,
          name: fac.name,
          aliases: fac.aliases || [],
        }));
        f.fromRepo.add('_faction.json');
        await Promise.all(
          (fac.units || []).map(async file => {
            f.units[file] = await getJSON(pathOf(slug, file));
            f.fromRepo.add(file);
          }),
        );
      }),
    );

    // Changes kept in this browser.
    const d = Drafts.all();
    for (const [path, json] of Object.entries(d.files)) {
      const m = path.match(/^data\/datasheets\/([a-z0-9-]+)\/([^/]+\.json)$/);
      if (!m) continue;
      const [, slug, file] = m;
      const f = (factions[slug] = factions[slug] || { meta: null, units: {}, fromRepo: new Set() });
      if (file === '_faction.json') f.meta = json;
      else f.units[file] = json;
    }
    for (const path of d.deleted) {
      const m = path.match(/^data\/datasheets\/([a-z0-9-]+)\/([^/]+\.json)$/);
      if (!m || !factions[m[1]]) continue;
      if (m[2] === '_faction.json') delete factions[m[1]];
      else delete factions[m[1]].units[m[2]];
    }
    const rules = d.files[`${ROOT}rules.json`] || repoRules;

    // Index and flat file map in the shape the simulator and tools use.
    const outIndex = { factions: {} },
      files = {};
    for (const [slug, f] of Object.entries(factions)) {
      if (!f.meta) continue;
      const unitFiles = Object.keys(f.units).sort();
      outIndex.factions[slug] = {
        name: f.meta.name,
        aliases: f.meta.aliases || [],
        fictional: !!f.meta.fictional,
        units: unitFiles,
      };
      unitFiles.forEach(file => {
        files[`${slug}/${file}`] = f.units[file];
      });
    }
    return {
      rules,
      factions,
      index: outIndex,
      files,
      repoRules,
      pathOf,
      rulesPath: `${ROOT}rules.json`,
      isDraft: path => path in Drafts.all().files,
    };
  }

  return { load, pathOf };
})();
