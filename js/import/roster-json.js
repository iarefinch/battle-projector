/**
 * Reads a New Recruit roster exported as JSON (the BattleScribe roster layout) into an army list and
 * a datasheet per unit: stat lines, weapon profiles, rule names, ability names, who a leader can join,
 * and the sizes and points seen in the list.
 *
 *   RosterJson.looksLike(text)                  true for a JSON roster
 *   RosterJson.read(text, { catalogue, army })  → { list, sheets: [datasheet without id], notes: { unit: [text] } }
 *
 * The export also holds Games Workshop's rules text. It is dropped here and never stored; the only things
 * read from a description are an invulnerable save's number and the unit names after "attached to".
 *
 * Shared by browser and Node (global `RosterJson`). No DOM.
 */
(function (root) {
  'use strict';

  const node = typeof module === 'object' && module.exports;
  const P = node ? require('./sheet-parts.js') : root.SheetParts;
  const L = node ? require('./list-parts.js') : root.ListParts;
  const M = node ? require('../datasheet-model.js') : root.DatasheetModel;

  const arr = v => (Array.isArray(v) ? v : []);
  const kids = n => arr(n.selections);
  const count = n => (Number.isInteger(n.number) && n.number > 0 ? n.number : 1);
  const typeOf = p => String(p.typeName || '').toLowerCase();
  const isStats = p => /^(unit|model)$/.test(typeOf(p));
  const isWeapon = p => /weapon/.test(typeOf(p));
  const isAbility = p => /abilit/.test(typeOf(p));
  const isEnhancement = n =>
    /\benhancements?\b/i.test(String(n.group || '')) || /^enhancements?$/i.test(String(n.name || ''));
  const isWarlord = n => /^warlord$/i.test(P.name(n.name));

  /** A profile's characteristics as { NAME: text }. */
  const values = p =>
    Object.fromEntries(
      arr(p.characteristics).map(c => [String(c.name || '').toUpperCase(), c.$text ?? c.value ?? c._ ?? '']),
    );

  /** Points of one node alone. */
  const ownPoints = n => {
    const c = arr(n.costs).find(x => /^\s*(pts|points)\s*$/i.test(String(x.name || '')));
    return c ? Math.round(Number(c.value)) || 0 : 0;
  };

  /** Visit a node and everything under it; return false from fn to leave a branch. */
  function walk(n, fn, parents = []) {
    if (fn(n, parents) === false) return;
    kids(n).forEach(k => walk(k, fn, [...parents, n]));
  }

  const hasStats = n => {
    let yes = false;
    walk(n, x => {
      if (arr(x.profiles).some(isStats)) yes = true;
    });
    return yes;
  };

  const parse = text => {
    const data = JSON.parse(text);
    const roster = data && (data.roster || data);
    return roster && Array.isArray(roster.forces) ? { data, roster } : null;
  };

  function looksLike(text) {
    if (!/^\s*\{/.test(text)) return false;
    try {
      return !!parse(text);
    } catch {
      return false;
    }
  }

  /** "Chaos - Death Guard" → "Death Guard". */
  const factionOf = force =>
    P.name(
      String(force.catalogueName || '')
        .split(/\s+-\s+/)
        .pop(),
    ).replace(/\s+library$/i, '');

  /** Detachments, battle size and force disposition are picked as selections beside the units. */
  function readSetting(n, list) {
    const label = P.name(n.name).toLowerCase();
    const picked = kids(n).map(k => P.name(k.name));
    if (/^detachments?( choice)?$/.test(label))
      picked.forEach(name => list.detachments.push({ name, points: null }));
    else if (/^battle size$/.test(label) && picked[0]) {
      const m = picked[0].match(/^(?:\d+\.\s*)?(.+?)\s*\(\s*([\d,]+)\s*point/i);
      if (m) list.battleSize = { name: m[1], points: Number(m[2].replace(/\D/g, '')) };
    } else if (/force disposition/.test(label) && picked[0]) list.forceDisposition = picked[0];
  }

  /** The units a leader can join, from the list of names after "attached to the following units:". */
  function canLead(text) {
    const after = String(text || '')
      .split(/:\s*/)
      .slice(1)
      .join(': ');
    return after
      .split(/[\n■•▪*^,;]+/)
      .map(x => P.name(x).replace(/\.$/, ''))
      .filter(x => x && x.length < 60 && !/\b(this|you|can|attached|model)\b/i.test(x));
  }

  /** Read one unit: its entry in the list and its datasheet. */
  function readUnit(top, { catalogue, skipRules, faction }) {
    const label = P.name(top.name);
    const notes = [];
    const entry = L.unit(label, 0);
    entry.section = P.name((arr(top.categories).find(c => c.primary) || {}).name || '').toUpperCase();
    const sheet = {
      name: label,
      keywords: [],
      profiles: [],
      rules: [],
      weapons: [],
      wargear: [],
      abilities: [],
    };
    const nested = []; // a unit inside this one: joined to it in the list
    const rowOf = new Map(); // model node → its row in the list
    const loose = []; // gear that isn't under a model
    let enhancementPoints = 0;

    const factions = arr(top.categories)
      .map(c => P.name(c.name))
      .filter(c => /^faction:/i.test(c))
      .map(c => c.replace(/^faction:\s*/i, ''));
    for (const c of arr(top.categories)) {
      const k = P.name(c.name);
      if (
        k &&
        !/^(faction:|configuration|reference|uncategori[sz]ed|warlord$)/i.test(k) &&
        !sheet.keywords.includes(k)
      )
        sheet.keywords.push(k);
    }

    // An ally from another faction keeps that faction as a keyword: rules ask for it ("Legions of Excess").
    if (factions.length && !factions.some(f => M.same(f, faction))) sheet.keywords.push(...factions);

    const addRule = text => {
      const r = P.rule(text, catalogue);
      // Weapon rules named without their value ("Sustained Hits"), and allied factions' own names.
      const known =
        (catalogue.rules || []).some(x => M.same(x.name, r.text)) || factions.some(f => M.same(f, r.text));
      if (r.kind === 'unit') {
        if (!sheet.rules.includes(r.text)) sheet.rules.push(r.text);
      } else if (r.kind === null && !known && !skipRules.some(x => M.same(x, r.text)))
        notes.push(`Rule not kept (not in the rules catalogue): ${r.text}`);
    };
    const addWeapon = w => {
      if (!sheet.weapons.some(x => M.same(x.name, w.name) && x.type === w.type)) sheet.weapons.push(w);
    };

    // Models first, so gear can find its row whatever the order.
    walk(top, n => {
      if (n !== top && String(n.type) === 'unit') {
        nested.push(n);
        return false;
      }
      if (n === top || String(n.type) !== 'model') return;
      const name = P.modelName(n.name);
      let row = entry.models.find(m => M.same(m.name, name));
      if (!row) entry.models.push((row = { count: 0, name, wargear: [] }));
      row.count += count(n);
      rowOf.set(n, row);
    });

    /** A model's stat line: the profile named like it, else the nearest one above it. */
    const statsFor = (name, nodes) => {
      for (const n of nodes) {
        const found = arr(n.profiles).filter(isStats);
        if (found.length) return found.find(p => P.alike(P.modelName(p.name), name)) || found[0];
      }
      return null;
    };
    const invFor = nodes => {
      for (const n of nodes)
        for (const x of [...arr(n.profiles).filter(isAbility), ...arr(n.rules)]) {
          if (!P.isInvulnerable(x.name)) continue;
          const r = P.invulnerable(P.name(x.name), x.characteristics ? values(x).DESCRIPTION : x.description);
          if (r) return r;
        }
      return null;
    };
    const addProfile = (name, nodes) => {
      if (sheet.profiles.some(p => M.same(p.name, name))) return;
      const stats = statsFor(name, nodes);
      const prof = stats ? P.profile(name, values(stats)) : { name };
      const inv = prof.inv ? null : invFor(nodes);
      if (inv) {
        prof.inv = inv.inv;
        if (inv.conditional)
          notes.push(`${name}: its ${inv.inv}+ invulnerable save has a condition; check it`);
      }
      sheet.profiles.push(prof);
    };

    walk(top, (n, parents) => {
      if (n !== top && String(n.type) === 'unit') return false;
      entry.points += ownPoints(n);
      if (isWarlord(n)) {
        entry.warlord = true;
        return false;
      }
      if (n !== top && isEnhancement(n)) {
        // "Enhancements" may be a heading with the chosen one inside, or the enhancement itself.
        const chosen = /^enhancements?$/i.test(P.name(n.name)) ? kids(n) : [n];
        chosen.forEach(e => entry.enhancements.push(P.name(e.name)));
        walk(n, x => {
          enhancementPoints += ownPoints(x);
          if (x !== n) entry.points += ownPoints(x);
        });
        return false;
      }
      const isModel = n === top || rowOf.has(n);
      const line = [n, ...parents.slice().reverse()];
      if (rowOf.has(n)) addProfile(P.modelName(n.name), line);
      if (isModel) arr(n.rules).forEach(r => P.isInvulnerable(r.name) || addRule(r.name));

      for (const p of arr(n.profiles).filter(isAbility)) {
        const name = P.name(p.name);
        if (P.isInvulnerable(name)) continue;
        if (/^leader$/i.test(name)) {
          const who = canLead(values(p).DESCRIPTION);
          if (who.length) sheet.leader = { canLead: who };
          addRule('Leader');
        } else if (P.rule(name, catalogue).kind === 'unit') addRule(name);
        else if (!skipRules.some(x => M.same(x, name)) && !sheet.abilities.some(a => M.same(a.name, name)))
          sheet.abilities.push(P.ability(name));
      }

      // Gear: named after its weapon profiles ("Plasma gun – standard" and "– supercharge" are one gun).
      const weapons = arr(n.profiles)
        .filter(isWeapon)
        .map(p => {
          const v = values(p);
          return P.weapon(
            p.name,
            /melee/i.test(typeOf(p)) || /^melee$/i.test(String(v.RANGE).trim()),
            v,
            catalogue,
          );
        });
      weapons.forEach(addWeapon);
      const gear = [...new Set(weapons.map(w => M.base(w.name)))];
      if (!isModel && !weapons.length && !kids(n).length) {
        const item = P.name(n.name);
        gear.push(item);
        if (!sheet.wargear.some(g => M.same(g, item))) sheet.wargear.push(item);
      }
      const owner = line.find(x => rowOf.has(x));
      gear.forEach(g => {
        if (owner) L.addGear(rowOf.get(owner).wargear, g, isModel ? count(n) : perRow(n, owner));
        else loose.push([g, isModel ? 1 : count(n)]);
      });
    });

    // A gear count is the total for its models. "1" under a group whose models all need it means one each.
    function perRow(n, owner) {
      const c = count(n),
        models = count(owner);
      const guns = kids(owner).filter(k => arr(k.profiles).some(isWeapon));
      return c === 1 && models > 1 && guns.length && guns.every(k => count(k) === 1) ? models : c;
    }

    if (entry.models.length) {
      const main = entry.models.reduce((a, b) => (b.count > a.count ? b : a));
      loose.forEach(([g, c]) => L.addGear(main.wargear, g, c));
    } else {
      addProfile(label, [top]);
      loose.forEach(([g, c]) => L.addGear(entry.wargear, g, c));
      const n = count(top);
      if (n > 1) entry.models.push({ count: n, name: label, wargear: entry.wargear.splice(0) });
    }
    // Weapons the export shows but no model carries: on the datasheet, not in the list.
    arr(top.sheetOnly).forEach(p =>
      addWeapon(P.weapon(p.name, /melee/i.test(typeOf(p)), values(p), catalogue)),
    );
    if (sheet.wargear.length)
      notes.push(
        `Carries ${sheet.wargear.join(', ')}: check its numbers (e.g. Leadership) don't already include it`,
      );
    if (sheet.rules.includes('Leader') && !sheet.leader)
      notes.push("Who it can lead isn't in this export: add it under Basics");
    if (!sheet.wargear.length) delete sheet.wargear;

    const size = entry.models.reduce((n, m) => n + m.count, 0) || 1;
    entry.modelCount = size;
    sheet.composition = {
      models: (entry.models.length ? entry.models : [{ name: label, count: 1 }]).map(m => ({
        profile: m.name,
        min: m.count,
        max: m.count,
      })),
      points: [{ models: size, points: entry.points - enhancementPoints }],
    };
    return { entry, sheet, notes: [...new Set(notes)], nested };
  }

  function read(text, opts) {
    const found = parse(text);
    if (!found) throw new Error("That JSON isn't a New Recruit roster.");
    return readRoster({ ...found.roster, name: found.data.name || found.roster.name }, opts);
  }

  /** Read a roster object (also used by js/import/roster-html.js, which builds one from a page). */
  function readRoster(roster, { catalogue = { rules: [] }, army = null } = {}) {
    const list = L.list('new-recruit');
    list.name = P.name(roster.name) || 'New Recruit list';
    list.points = ownPoints(roster) || null;
    const skipRules = ((army && army.armyRules) || []).map(r => r.name.replace(/\s*\(aura\)$/i, ''));
    const sheets = [];
    const notes = {};
    let group = 0;

    const addUnit = (n, joined) => {
      const u = readUnit(n, { catalogue, skipRules, faction: list.faction });
      list.units.push(u.entry);
      sheets.push(u.sheet);
      notes[u.sheet.name] = [...new Set([...(notes[u.sheet.name] || []), ...u.notes])];
      if (joined) u.entry.group = joined;
      if (u.nested.length) {
        const g = (u.entry.group = joined || ++group);
        u.nested.forEach(x => addUnit(x, g));
        const team = list.units.filter(x => x.group === g);
        const lead = x =>
          /\bcharacter|epic hero\b/i.test((sheets[list.units.indexOf(x)].keywords || []).join(' '));
        team.forEach(x => (x.attached = { role: lead(x) ? 'leader' : 'bodyguard', note: '' }));
      }
    };
    const readForce = f => {
      if (!list.faction) list.faction = factionOf(f);
      kids(f).forEach(n => {
        if (/^(unit|model)$/.test(String(n.type)) || hasStats(n)) addUnit(n, null);
        else readSetting(n, list);
      });
      arr(f.forces).forEach(readForce);
    };
    roster.forces.forEach(readForce);
    if (!list.units.length) throw new Error('No units found in that roster.');
    return { list: L.finish(list), sheets, notes };
  }

  const api = { looksLike, read, readRoster };
  if (node) module.exports = api;
  else root.RosterJson = api;
})(this);
