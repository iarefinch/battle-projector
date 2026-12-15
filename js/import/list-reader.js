/**
 * One way in for every kind of list a player can paste: works out the format and hands it to its reader.
 *
 *   ListReader.read(text, { catalogue, army, name }) →   (name: for formats that don't hold the list's name)
 *     { format, stats, lists: [army list], sheets: [datasheet], notes: { unit name: [text] }, faction }
 *       stats   true when the text has stat lines and weapon profiles, not just names
 *       sheets  one datasheet per kind of unit (stats where the text has them, outlines for the rest)
 *   ListReader.fromList(list, { army })   the same for a list that's already been read or saved
 *   ListReader.lists(text, { armies, name })   just the army lists; throws when there are none. `armies` (every
 *                                         army.json) lets a web page's enhancements and detachment be recognised
 *
 * | Format                              | Reader                  | Stats |
 * | New Recruit, JSON                   | js/import/roster-json.js | yes  |
 * | New Recruit, web page (.html)       | js/import/roster-html.js | yes  |
 * | New Recruit printout, stat tables   | js/import/stat-text.js   | yes  |
 * | New Recruit, text (WTC layouts)     | js/import/roster-text.js | no   |
 * | Warhammer 40,000 app                | js/list-gwapp.js         | no   |
 *
 * Shared by browser and Node (global `ListReader`). No DOM.
 */
(function (root) {
  'use strict';

  const node = typeof module === 'object' && module.exports;
  const P = node ? require('./sheet-parts.js') : root.SheetParts;
  const RosterJson = node ? require('./roster-json.js') : root.RosterJson;
  const RosterHtml = node ? require('./roster-html.js') : root.RosterHtml;
  const RosterText = node ? require('./roster-text.js') : root.RosterText;
  const StatText = node ? require('./stat-text.js') : root.StatText;
  const SheetDraft = node ? require('./sheet-draft.js') : root.SheetDraft;
  const ListGWApp = node ? require('../list-gwapp.js') : root.ListGWApp;
  const M = node ? require('../datasheet-model.js') : root.DatasheetModel;

  /** Things worth checking by eye: leaders and enhancements list apps may have applied already. */
  function appliedNotes(lists, sheets, notes) {
    const say = (name, text) => {
      const n = (notes[name] = notes[name] || []);
      if (!n.includes(text)) n.push(text);
    };
    const units = lists.flatMap(l => l.units);
    for (const u of units)
      if (u.enhancements.length)
        say(
          P.name(u.name),
          `Carries ${u.enhancements.join(', ')}: check its numbers don't already include it`,
        );
    for (const lead of sheets)
      for (const name of (lead.leader && lead.leader.canLead) || [])
        for (const s of sheets)
          if (s !== lead && M.same(s.name, name))
            say(
              s.name,
              `${lead.name} can lead it: check the weapon rules don't include any that come from ${lead.name}`,
            );
  }

  function fromList(list, { army = null, format = 'Saved list' } = {}) {
    return {
      format,
      stats: false,
      lists: [list],
      sheets: SheetDraft.fromList(list, { army }),
      notes: {},
      faction: list.faction,
    };
  }

  function read(text, opts = {}) {
    const t = String(text || '').trim();
    if (!t) throw new Error('Nothing to read: paste a list first.');
    if (RosterHtml.looksLike(t)) {
      const r = RosterHtml.read(t, opts);
      const sheets = SheetDraft.combine(r.sheets);
      appliedNotes([r.list], sheets, r.notes);
      return {
        format: 'New Recruit (web page)',
        stats: true,
        lists: [r.list],
        sheets,
        notes: r.notes,
        faction: r.list.faction,
      };
    }
    if (/^</.test(t)) throw new Error("That's a web page, but not a New Recruit list with unit cards.");
    if (/^[{[]/.test(t)) {
      if (!RosterJson.looksLike(t))
        throw new Error(
          "That's JSON, but not a New Recruit roster. If it was cut off while copying, choose the .json file instead.",
        );
      const r = RosterJson.read(t, opts);
      const sheets = SheetDraft.combine(r.sheets);
      appliedNotes([r.list], sheets, r.notes);
      return {
        format: 'New Recruit (JSON)',
        stats: true,
        lists: [r.list],
        sheets,
        notes: r.notes,
        faction: r.list.faction,
      };
    }

    let lists = [],
      format = '',
      problem = null;
    try {
      if (RosterText.looksLike(t)) {
        lists = [RosterText.read(t)];
        format = 'New Recruit (text)';
      } else {
        lists = ListGWApp.parseAll(t);
        format = '40k app';
      }
    } catch (e) {
      problem = e; // maybe it's only stat tables
    }
    const found = StatText.looksLike(t) ? StatText.read(t, opts) : { sheets: [], notes: {}, faction: '' };
    if (!lists.length && !found.sheets.length) throw problem || new Error('No units found in that text.');

    // Stats where there are some, outlines for the rest of the list; the outline adds sizes and points.
    const notes = found.notes;
    const sheets = SheetDraft.combine(found.sheets);
    for (const o of lists.flatMap(l => SheetDraft.fromList(l, opts))) {
      const i = sheets.findIndex(s => M.same(s.name, o.name));
      if (i < 0) sheets.push(o);
      else {
        sheets[i] = SheetDraft.fill(o, sheets[i]).ds;
        delete notes[o.name];
      }
    }
    if (found.sheets.length) appliedNotes(lists, sheets, notes);
    return {
      format: found.sheets.length ? (format ? `${format} with stat tables` : 'Stat tables') : format,
      stats: found.sheets.length > 0,
      lists,
      sheets,
      notes,
      faction: (lists[0] && lists[0].faction) || found.faction,
    };
  }

  /** Just the army lists, for places that don't need datasheets (Lists tab, simulator, replays). */
  function lists(text, { armies = [], name } = {}) {
    let r = read(text, { name });
    const army = armies.find(
      a => a && [a.name, ...(a.aliases || [])].some(n => r.faction && M.same(n, r.faction)),
    );
    if (army) r = read(text, { army, name });
    if (!r.lists.length) throw new Error('That text has stat tables but no army list.');
    return r.lists;
  }

  const api = { read, fromList, lists };
  if (node) module.exports = api;
  else root.ListReader = api;
})(this);
