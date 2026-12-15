/**
 * Datasheets from army lists: outlines for units a list names, and filling the gaps of datasheets that
 * are already there. Nothing here guesses a number: what a list doesn't say stays blank and shows as
 * unfinished (DatasheetModel.gaps), and numbers already typed in always win.
 *
 *   SheetDraft.fromList(list, { army })      → [datasheet]  one per kind of unit: models, gear, sizes, points
 *   SheetDraft.combine(sheets)               → [datasheet]  the same unit seen several times, as one
 *   SheetDraft.fill(existing, incoming)      → { ds, added: [text], differs: [text] }
 *   SheetDraft.finish(ds, { slug, faction, source }) → a datasheet ready to save (id, marks, source)
 *
 * Shared by browser and Node (global `SheetDraft`). No DOM.
 */
(function (root) {
  'use strict';

  const node = typeof module === 'object' && module.exports;
  const P = node ? require('./sheet-parts.js') : root.SheetParts;
  const M = node ? require('../datasheet-model.js') : root.DatasheetModel;

  const copy = x => JSON.parse(JSON.stringify(x));
  const WSTATS = ['range', 'A', 'skill', 'S', 'AP', 'D'];
  const blankProfile = p => [...M.STATS, 'inv'].every(k => M.blank(p[k]));
  const blankWeapon = w => ['A', 'S', 'AP', 'D'].every(k => M.blank(w[k]));
  /** Gear that is never a weapon, going by its name or the app's "(Aura)" note. */
  const isKit = g => /\b(icon|instrument|banner|vexilla)\b/i.test(g.name) || /aura/i.test(g.note || '');

  /** Points of a unit's enhancements from the army's detachments, or null if one isn't known. */
  function enhancementPoints(u, army) {
    const known = ((army && army.detachments) || []).flatMap(d => d.enhancements || []);
    return (u.enhancements || []).reduce((t, e) => {
      const hit = known.find(k => M.same(k.name, e));
      return t === null || !hit ? null : t + (hit.points || 0);
    }, 0);
  }

  /** One list entry as an outline datasheet. */
  function outline(u, army) {
    const ds = { name: P.name(u.name), keywords: [], profiles: [], rules: [], weapons: [], abilities: [] };
    const section = String(u.section || '');
    if (/^characters?$/i.test(section) || (u.attached && u.attached.role === 'leader'))
      ds.keywords.push('Character');
    if (/^battleline$/i.test(section) || /battleline/i.test((u.attached && u.attached.note) || ''))
      ds.keywords.push('Battleline');
    const rows = (u.models || []).length ? u.models : [{ name: ds.name, count: 1, wargear: u.wargear }];
    const counts = {};
    for (const r of rows) {
      const name = P.modelName(r.name);
      counts[name] = (counts[name] || 0) + r.count;
      if (!ds.profiles.some(p => M.same(p.name, name))) ds.profiles.push({ name });
      for (const g of r.wargear || []) {
        const item = P.name(g.name);
        if (isKit(g)) ds.wargear = [...new Set([...(ds.wargear || []), item])];
        else if (!ds.weapons.some(w => M.same(w.name, item))) ds.weapons.push({ name: item, keywords: [] });
      }
    }
    const extra = enhancementPoints(u, army);
    if (u.points && extra !== null)
      ds.composition = {
        models: Object.entries(counts).map(([profile, n]) => ({ profile, min: n, max: n })),
        points: [{ models: rows.reduce((n, r) => n + r.count, 0), points: u.points - extra }],
      };
    return ds;
  }

  const fromList = (list, { army = null } = {}) => combine(list.units.map(u => outline(u, army)));

  /** Widen a unit's make-up with another size of it: more sizes, wider model ranges, later-copy prices. */
  function widen(mine, theirs, nth) {
    for (const m of theirs.models) {
      const have = mine.models.find(x => M.same(x.profile, m.profile));
      if (!have) mine.models.push({ ...m, min: 0 });
      else {
        have.min = Math.min(have.min, m.min);
        have.max = Math.max(have.max, m.max);
      }
    }
    // A model type this size doesn't have is optional.
    mine.models.forEach(x => theirs.models.some(m => M.same(m.profile, x.profile)) || (x.min = 0));
    for (const p of theirs.points) {
      const base = mine.points.find(x => x.models === p.models && !x.from);
      if (!base) mine.points.push({ ...p });
      // Dearer than the same size earlier in this list: the price from that copy on.
      else if (nth && p.points > base.points && !mine.points.some(x => x.models === p.models && x.from))
        mine.points.push({ ...p, from: nth });
    }
    mine.points.sort((a, b) => (a.from || 1) - (b.from || 1) || a.models - b.models);
  }

  function combine(sheets) {
    const out = [];
    const copies = new Map();
    for (const s of sheets) {
      const have = out.find(x => M.same(x.name, s.name));
      if (!have) {
        const fresh = copy(s);
        out.push(fresh);
        copies.set(fresh, 1);
        continue;
      }
      const nth = copies.get(have) + 1;
      copies.set(have, nth);
      const { ds } = fill(have, { ...s, composition: undefined });
      Object.assign(have, ds);
      if (s.composition) {
        if (have.composition) widen(have.composition, s.composition, nth);
        else have.composition = copy(s.composition);
      }
    }
    return out;
  }

  /**
   * Fill a datasheet's gaps from another reading of the same unit. Anything already typed in stays;
   * where both have a number and they disagree, it's reported in `differs`.
   */
  function fill(existing, incoming) {
    const ds = copy(existing);
    const add = copy(incoming);
    const added = [],
      differs = [];
    const unfinished = M.gaps(existing).length > 0;
    ds.profiles = ds.profiles || [];
    ds.weapons = ds.weapons || [];

    /** Fill blank fields of `mine` from `theirs`; returns how many were filled. */
    const numbers = (mine, theirs, keys, label) => {
      let n = 0;
      for (const k of keys) {
        if (M.blank(theirs[k])) continue;
        if (M.blank(mine[k])) {
          mine[k] = theirs[k];
          n++;
        } else if (mine[k] !== theirs[k])
          differs.push(`${label} ${k}: yours ${mine[k]}, the list ${theirs[k]}`);
      }
      return n;
    };

    // Models. A single stat line for the whole unit gives every model type its numbers.
    const real = (add.profiles || []).filter(p => !blankProfile(p));
    const shared =
      real.length === 1 && !ds.profiles.some(p => M.profile({ profiles: [p] }, real[0].name))
        ? real[0]
        : null;
    if (shared && ds.profiles.length) {
      ds.profiles.forEach(p => {
        if (blankProfile(p) && numbers(p, shared, [...M.STATS, 'inv'], p.name))
          added.push(`stat line for ${p.name}`);
      });
    } else
      for (const p of add.profiles || []) {
        const mine = M.profile(ds, p.name);
        if (mine) {
          // No invulnerable save is a real answer on a finished stat line: point it out, don't add it.
          const had = M.STATS.every(k => !M.blank(mine[k]));
          if (had && !mine.inv && p.inv) differs.push(`${mine.name} Inv: yours none, the list ${p.inv}+`);
          const n = numbers(
            mine,
            p,
            had ? [...M.STATS, ...(mine.inv ? ['inv'] : [])] : [...M.STATS, 'inv'],
            mine.name,
          );
          if (n) added.push(`stat line for ${mine.name}`);
        } else if (!blankProfile(p) || !ds.profiles.length) {
          ds.profiles.push(p);
          added.push(`model ${p.name}`);
        }
      }
    // A placeholder stat line nothing refers to goes once a real one is there.
    const used = p => ((ds.composition || {}).models || []).some(m => M.same(m.profile, p.name));
    if (ds.profiles.some(p => !blankProfile(p)))
      ds.profiles = ds.profiles.filter(p => !blankProfile(p) || used(p) || real.length === 0);

    // Wargear first: an outline may have listed an icon as a weapon.
    for (const g of add.wargear || []) {
      const i = ds.weapons.findIndex(w => M.same(w.name, g) && blankWeapon(w));
      if (i >= 0) ds.weapons.splice(i, 1);
      if (!(ds.wargear || []).some(x => M.same(x, g))) {
        ds.wargear = [...(ds.wargear || []), g];
        added.push(g);
      }
    }
    for (const w of add.weapons || []) {
      if (blankWeapon(w)) {
        // Only a name: new to the datasheet, or nothing to add.
        if (!M.knowsGear(ds, w.name)) {
          ds.weapons.push(w);
          added.push(w.name);
        }
        continue;
      }
      const mine = M.profilesOf(ds, w.name).find(x => !x.type || x.type === w.type);
      if (mine && !blankWeapon(mine)) {
        if (!mine.type) mine.type = w.type;
        if (numbers(mine, w, WSTATS, mine.name)) added.push(`numbers for ${mine.name}`);
        continue;
      }
      // A name-only weapon is replaced by its real profile, or profiles ("– strike" and "– sweep").
      const i = ds.weapons.findIndex(x => blankWeapon(x) && M.same(M.base(x.name), M.base(w.name)));
      if (i >= 0) ds.weapons.splice(i, 1, w);
      else ds.weapons.push(w);
      added.push(w.name);
    }

    const union = (key, label) => {
      for (const x of add[key] || [])
        if (!(ds[key] || []).some(y => M.same(y, x))) {
          ds[key] = [...(ds[key] || []), x];
          added.push(`${label} ${x}`);
        }
    };
    // Only where nothing's been chosen yet: a finished datasheet's keywords and rules are deliberate.
    if (unfinished || !(ds.keywords || []).length) union('keywords', 'keyword');
    if (unfinished || !(ds.rules || []).length) union('rules', 'rule');
    const plain = n => String(n).replace(/\s*\(aura\)$/i, '');
    for (const a of add.abilities || [])
      if (!(ds.abilities || []).some(x => M.same(plain(x.name), plain(a.name)))) {
        ds.abilities = [...(ds.abilities || []), a];
        added.push(`ability ${a.name} (name only)`);
      }
    if (add.leader && !ds.leader) {
      ds.leader = add.leader;
      added.push('who it can lead');
    }
    if (add.composition) {
      if (!ds.composition || !(ds.composition.points || []).length) {
        // Only model types this datasheet has can be in its make-up.
        const models = add.composition.models.map(m => ({
          ...m,
          profile: (M.profile(ds, m.profile) || { name: null }).name,
        }));
        if (models.every(m => m.profile)) {
          ds.composition = { ...add.composition, models };
          added.push('unit size and points');
        }
      } else
        for (const p of add.composition.points) {
          const cost = M.pointsFor(ds, p.models);
          const r = M.range(ds);
          if (cost !== null) {
            if (
              cost !== p.points &&
              !M.laterPrices(ds).some(x => x.models === p.models && x.points === p.points)
            )
              differs.push(`${p.models} models: yours ${cost} pts, the list ${p.points}`);
          } else if (unfinished) {
            widen(ds.composition, { models: add.composition.models, points: [p] });
            added.push(`${p.models} models for ${p.points} pts`);
          } else if (!r || (p.models >= r.min && p.models <= r.max)) {
            ds.composition.points.push(p);
            added.push(`${p.models} models for ${p.points} pts`);
          } else differs.push(`${p.models} models isn't a size on your datasheet`);
        }
    }
    return { ds, added: [...new Set(added)], differs };
  }

  /** Ready to save: its id, the army's name, where it came from, and the unfinished marks. */
  function finish(ds, { slug, faction, source }) {
    const out = { id: `${slug}/${P.slug(ds.name)}`, aliases: [], ...copy(ds), faction };
    if (!out.source || !out.source.checked) out.source = source;
    return M.withStatus(out);
  }

  const api = { fromList, combine, fill, finish };
  if (node) module.exports = api;
  else root.SheetDraft = api;
})(this);
