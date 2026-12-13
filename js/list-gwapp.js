/**
 * Reads army lists exported as text from the official Warhammer 40,000 app
 * (Share → copy text) into the army-list object described in docs/army-list-format.md.
 *
 * Shared by the viewer (as the global `ListGWApp`) and by Node tools and tests (via require).
 * No dependencies, no DOM.
 *
 *   ListGWApp.parse(text)      → one list (the first in the text)
 *   ListGWApp.parseAll(text)   → every list in the text (exports can be pasted back to back)
 *   ListGWApp.looksLike(text)  → true if the text appears to be a 40k app export
 */
(function (root) {
  'use strict';

  const SOURCE = '40k-app';
  const BATTLE_SIZES = ['Combat Patrol', 'Incursion', 'Strike Force', 'Onslaught'];

  // "1'505", "1’505", "1,505" or "1505" → 1505
  const num = s => Number(String(s).replace(/[^\d]/g, ''));
  // "Name (1'505 Points)" → { name, points }   (also "Pts", "pts")
  const RE_COSTED = /^(.*\S)\s*\(\s*([\d'’,.\s]+?)\s*(?:points?|pts)\s*\)\s*$/i;
  const RE_DETACHMENT = /^(.*\S)\s*\(\s*([\d'’,]+)\s*detachment\s*points?\s*\)\s*$/i;
  const RE_FOOTER = /^exported with app version:\s*(\S+)(?:\s*\([^)]*\))?\s*,\s*data version:\s*(\S+)/i;
  const RE_SECTION = /^[A-Z][A-Z0-9 &'’/-]+$/; // ATTACHED UNITS, CHARACTERS, OTHER DATASHEETS…
  const RE_ATTACHED_GROUP = /^attached unit\s+(\d+)$/i;
  const RE_BULLET = /^(\s*)([•◦▪●○\-*])\s*(.+)$/; // "  • 1x Manreaper", "     ◦ 2x Plaguespurt gauntlet"
  const SUB_BULLETS = '◦○'; // second-level bullets in the app's export
  const RE_COUNT = /^(\d+)\s*x\s+(.+)$/i; // "5x Manreaper"

  /**
   * Nesting level of a bullet line: 1 for unit lines (•), 2 for a model's wargear (◦).
   * Uses the bullet character first, so it still works when a chat app strips the indentation.
   */
  function level(b) {
    if (SUB_BULLETS.includes(b[2])) return 2;
    return b[1].replace(/\t/g, '    ').length >= 3 ? 2 : 1;
  }

  /** "Icon of Despair (Aura)" → { name: "Icon of Despair", note: "Aura" } */
  function splitNote(s) {
    const m = s.match(/^(.*\S)\s*\(([^)]*)\)$/);
    return m ? { name: m[1], note: m[2] } : { name: s };
  }

  /** "1x Plasma gun" → { name, count } (+ note) */
  function item(s) {
    const m = s.match(RE_COUNT);
    return Object.assign({ count: m ? Number(m[1]) : 1 }, splitNote(m ? m[2] : s));
  }

  /** Split text holding several exports into one chunk per list (each ends at its footer line). */
  function chunks(text) {
    const lines = String(text).replace(/\r\n?/g, '\n').split('\n');
    const out = [];
    let cur = [];
    for (const line of lines) {
      cur.push(line);
      if (RE_FOOTER.test(line.trim())) {
        out.push(cur);
        cur = [];
      }
    }
    if (cur.some(l => l.trim())) out.push(cur);
    return out;
  }

  /** Parse one export (array of lines). */
  function parseChunk(lines) {
    const warnings = [];
    const list = {
      source: SOURCE,
      name: '',
      points: null,
      faction: '',
      detachments: [],
      forceDisposition: '',
      battleSize: null,
      units: [],
      app: null,
      warnings,
    };

    // Drop leading blank lines; keep indentation (it tells model rows from wargear rows).
    let i = 0;
    while (i < lines.length && !lines[i].trim()) i++;
    if (i === lines.length) throw new Error('The text is empty.');

    // 1. Title line: "El Grande Americano (1'505 Points)"
    const title = lines[i].trim().match(RE_COSTED);
    if (!title)
      throw new Error(
        `The first line should be the list name and points, like "My list (2'000 Points)". Found: "${lines[i].trim()}"`,
      );
    list.name = title[1];
    list.points = num(title[2]);
    i++;

    // 2. Header block: faction, detachment(s), force disposition, battle size — until the first section or unit.
    const header = [];
    for (; i < lines.length; i++) {
      const t = lines[i].trim();
      if (!t) {
        if (header.length) {
          i++;
          break;
        }
        continue;
      }
      if (RE_SECTION.test(t) || RE_FOOTER.test(t)) break;
      header.push(t);
    }
    for (const t of header) {
      const d = t.match(RE_DETACHMENT);
      const c = t.match(RE_COSTED);
      if (d) list.detachments.push({ name: d[1], points: num(d[2]) });
      else if (c && BATTLE_SIZES.some(b => c[1].toLowerCase() === b.toLowerCase()))
        list.battleSize = { name: c[1], points: num(c[2]) };
      else if (!list.faction) list.faction = t;
      else if (!list.forceDisposition) list.forceDisposition = t;
      else warnings.push(`Header line not recognised: "${t}"`);
    }
    if (!list.faction) warnings.push('No faction line found.');
    if (!list.detachments.length) warnings.push('No detachment line found.');

    // 3. Body: sections, attached-unit groups, units and their bullet lines.
    let section = '',
      group = null,
      unit = null,
      model = null;
    for (; i < lines.length; i++) {
      const raw = lines[i];
      const t = raw.trim();
      if (!t) continue;

      const foot = t.match(RE_FOOTER);
      if (foot) {
        list.app = { version: foot[1], data: foot[2] };
        break;
      }

      const g = t.match(RE_ATTACHED_GROUP);
      if (g) {
        group = Number(g[1]);
        unit = model = null;
        continue;
      }

      const b = raw.match(RE_BULLET);
      if (b) {
        if (!unit) {
          warnings.push(`Line outside a unit: "${t}"`);
          continue;
        }
        const depth = level(b);
        const text = b[3].trim();
        if (depth === 2 && model) {
          model.wargear.push(item(text));
          continue;
        } // ◦ wargear of a model row
        model = null;
        let m;
        if ((m = text.match(/^attached as:\s*(.+)$/i))) {
          const role = splitNote(m[1]);
          unit.attached = { role: role.name.toLowerCase(), note: role.note || '' };
        } else if (/^warlord$/i.test(text)) {
          unit.warlord = true;
        } else if ((m = text.match(/^enhancements?:\s*(.+)$/i))) {
          unit.enhancements.push(...m[1].split(/\s*,\s*/).filter(Boolean));
        } else {
          // "Nx Name": a model row if ◦ lines follow it, otherwise wargear on a single-model unit.
          const next = lines.slice(i + 1).find(l => l.trim());
          const nb = next && next.match(RE_BULLET);
          if (nb && level(nb) > depth) {
            model = Object.assign(item(text), { wargear: [] });
            unit.models.push(model);
          } else {
            unit.wargear.push(item(text));
          }
        }
        continue;
      }

      if (RE_SECTION.test(t)) {
        section = t;
        group = null;
        unit = model = null;
        continue;
      }

      const u = t.match(RE_COSTED);
      if (u) {
        unit = {
          name: u[1],
          points: num(u[2]),
          section,
          group: section.toUpperCase() === 'ATTACHED UNITS' ? group : null,
          attached: null,
          warlord: false,
          enhancements: [],
          models: [],
          wargear: [],
          modelCount: 0,
        };
        list.units.push(unit);
        model = null;
        continue;
      }
      warnings.push(`Line not recognised: "${t}"`);
    }

    // 4. Derived values and checks.
    for (const u of list.units) {
      u.modelCount = u.models.length ? u.models.reduce((n, m) => n + m.count, 0) : 1;
      if (u.group !== null && !u.attached)
        warnings.push(`${u.name} is in an attached unit but has no "Attached as" line.`);
    }
    const sum = list.units.reduce((n, u) => n + u.points, 0);
    if (list.points !== null && sum !== list.points)
      warnings.push(`Unit points add up to ${sum}, but the list says ${list.points}.`);
    if (list.battleSize && list.points > list.battleSize.points)
      warnings.push(
        `The list (${list.points}) is over the ${list.battleSize.name} limit (${list.battleSize.points}).`,
      );
    if (!list.app) warnings.push('No "Exported with App Version" line: the export may be cut off.');
    if (!list.units.length) throw new Error('No units found in the list.');
    return list;
  }

  function parseAll(text) {
    const parts = chunks(text);
    if (!parts.length) throw new Error('The text is empty.');
    return parts.map(parseChunk);
  }

  const parse = text => parseAll(text)[0];
  const looksLike = text => RE_FOOTER.test(text) || /\(\s*[\d'’,]+\s*detachment points?\s*\)/i.test(text);

  /** Units grouped as they are fielded: each attached group becomes one entry { name, points, units[] }. */
  function fielded(list) {
    const out = [],
      byGroup = {};
    for (const u of list.units) {
      if (u.group === null) {
        out.push({ name: u.name, points: u.points, units: [u] });
        continue;
      }
      let e = byGroup[u.group];
      if (!e) {
        e = byGroup[u.group] = { name: '', points: 0, units: [] };
        out.push(e);
      }
      e.units.push(u);
      e.points += u.points;
    }
    for (const e of out) {
      if (e.units.length > 1) {
        const lead = e.units.filter(u => u.attached && u.attached.role === 'leader');
        const body = e.units.filter(u => !lead.includes(u));
        e.name = [...lead, ...body].map(u => u.name).join(' + ');
      }
    }
    return out;
  }

  const api = { SOURCE, parse, parseAll, looksLike, fielded };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.ListGWApp = api;
})(this);
