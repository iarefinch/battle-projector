/**
 * Reads New Recruit's text exports (the WTC layouts, full and compact) into an army list. They hold
 * names, models, wargear and points, but no stats.
 *
 *   ++++++++++
 *   + FACTION KEYWORD: Chaos - Death Guard
 *   + DETACHMENT: Virulent Vectorium
 *   + TOTAL ARMY POINTS: 1475pts
 *   ++++++++++
 *   Char1: 1x Typhus (90 pts): Lakrimae                       (compact: gear on the unit's line)
 *   7x Plague Marines (125 pts)                               (full: model rows, then "N with" lines)
 *   • 1x Plague Champion
 *   1 with Plasma gun, Power fist
 *
 *   RosterText.looksLike(text)   RosterText.read(text) → army list
 *
 * Shared by browser and Node (global `RosterText`). No DOM.
 */
(function (root) {
  'use strict';

  const node = typeof module === 'object' && module.exports;
  const P = node ? require('./sheet-parts.js') : root.SheetParts;
  const L = node ? require('./list-parts.js') : root.ListParts;

  const RE_FIELD = /^\+\s*([A-Z][A-Z ]+?)\s*:\s*(.+?)\s*$/i;
  const RE_UNIT =
    /^(?:Char\d+:\s*)?(\d+)x\s+(.+?)\s*[([]\s*([\d,.'’]+)\s*(?:pts|points)\s*[)\]]\s*(?::\s*(.*))?$/i;
  const RE_MODEL = /^[•◦*-]\s*(\d+)x?\s+([^:[]+?)(?:\s*\[[^\]]*\])?\s*(?::\s*(.*))?$/;
  const RE_WITH = /^(\d+)\s+with\s+(.+)$/i;
  const RE_ENHANCEMENT = /^Enhancement:\s*(.+?)\s*\(\+?\s*\d+\s*pts?\s*\)\s*$/i;
  const RE_SECTION = /^[A-Z][A-Z0-9 \-/&]+$/;
  const digits = s => Number(String(s).replace(/\D/g, ''));

  const looksLike = text => /^\+\s*FACTION KEYWORD\s*:/im.test(text);

  function read(text) {
    const list = L.list('new-recruit');
    list.name = 'New Recruit list';
    let section = '',
      unit = null,
      row = null,
      size = 0;

    /** One gear name, or the warlord and enhancement marks that share its line. */
    const addItem = (item, times) => {
      const m = item.match(/^(\d+)x\s+(.+)$/i);
      const name = P.name(m ? m[2] : item);
      if (!name) return;
      const enh = name.match(/^(.+?)\s*\[\+?\s*\d+\s*pts?\s*\]$/i);
      if (/^warlord$/i.test(name)) unit.warlord = true;
      else if (enh) unit.enhancements.push(enh[1]);
      else L.addGear(row ? row.wargear : unit.wargear, name, (m ? Number(m[1]) : 1) * times);
    };
    /** "1 with Plasma gun, Power fist, 3 with Boltgun", or plain "Plasma gun, Power fist". */
    const addGearText = (t, times) => {
      let n = times;
      for (const part of String(t || '').split(/\s*,\s*/)) {
        const w = part.match(RE_WITH);
        if (w) n = Number(w[1]);
        addItem(w ? w[2] : part, n);
      }
    };
    /** Units printed without model rows still need one when they hold several models. */
    const close = () => {
      if (!unit) return;
      if (!unit.models.length && size > 1)
        unit.models.push({ count: size, name: unit.name, wargear: unit.wargear.splice(0) });
      unit.modelCount = size;
      unit = row = null;
    };

    for (const raw of String(text).split(/\r?\n/)) {
      const t = raw.trim();
      if (!t) continue;
      const field = t.match(RE_FIELD);
      if (field) {
        const [, key, value] = field;
        if (/^faction keyword$/i.test(key)) list.faction = P.name(value.split(/\s+-\s+/).pop());
        else if (/^detachments?$/i.test(key))
          value
            .split(/\s*,\s*/)
            .forEach(d => list.detachments.push({ name: P.name(d.replace(/\(.*\)$/, '')), points: null }));
        else if (/^total army points$/i.test(key)) list.points = digits(value.match(/[\d,.'’]+/) || 0);
        else if (/^points limit$/i.test(key)) list.battleSize = L.battleSize(digits(value));
        else if (/^force disposition$/i.test(key)) list.forceDisposition = P.name(value);
        else if (/^list name$/i.test(key)) list.name = P.name(value);
        continue;
      }
      if (/^\+/.test(t)) continue;
      const u = t.match(RE_UNIT);
      if (u) {
        close();
        size = Number(u[1]);
        unit = L.unit(P.name(u[2]), digits(u[3]));
        unit.section = section;
        list.units.push(unit);
        if (u[4]) addGearText(u[4], 1);
        continue;
      }
      const e = t.match(RE_ENHANCEMENT);
      if (e) {
        if (unit) unit.enhancements.push(P.name(e[1]));
        continue;
      }
      const w = t.match(RE_WITH);
      const m = t.match(RE_MODEL);
      if (unit && w) addGearText(t, 1);
      else if (unit && m) {
        const name = P.modelName(m[2]);
        row = unit.models.find(x => x.name === name);
        if (!row) unit.models.push((row = { count: 0, name, wargear: [] }));
        row.count += Number(m[1]);
        // Gear right after the colon is what each of those models carries.
        if (m[3]) addGearText(m[3], Number(m[1]));
      } else if (RE_SECTION.test(t)) {
        close();
        section = t;
      } else if (!list.units.length)
        continue; // secondary-mission summary under the header
      else list.warnings.push(`Line not recognised: "${t}"`);
    }
    close();
    if (!list.units.length) throw new Error('No units found in that New Recruit export.');
    return L.finish(list);
  }

  const api = { looksLike, read };
  if (node) module.exports = api;
  else root.RosterText = api;
})(this);
