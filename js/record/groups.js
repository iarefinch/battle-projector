/**
 * Recording a game: which leader joins which unit. Army lists from the 40k app say so; lists built or
 * typed here may not, so the Record page asks, offering only the units a leader's datasheet lets them lead.
 *
 *   RecordGroups.options(list, sheets) -> [{ leader: index, name, can: [index…] }] characters that can lead
 *   RecordGroups.defaults(list)        -> { leaderIndex: bodyguardIndex } as the list itself has them
 *   RecordGroups.groups(list, choice)  -> [[index…], …] every entry once: bodyguard (+ its leaders) or alone
 *
 * Pure; `sheets` are the army's datasheets. Uses ListCheck.findDatasheet, DatasheetModel and ListGWApp.
 */
(function (root) {
  'use strict';

  const node = typeof module === 'object' && module.exports;
  const ListCheck = node ? require('../list-check.js') : root.ListCheck;
  const M = node ? require('../datasheet-model.js') : root.DatasheetModel;
  const ListGWApp = node ? require('../list-gwapp.js') : root.ListGWApp;

  function options(list, sheets) {
    const out = [];
    list.units.forEach((u, i) => {
      const ds = ListCheck.findDatasheet(u.name, sheets);
      const can = (ds && ds.leader && ds.leader.canLead) || [];
      if (!can.length) return;
      const ok = list.units.map((v, j) => j).filter(j => j !== i && can.some(n => M.same(n, list.units[j].name) || M.same(n, M.base(list.units[j].name))));
      if (ok.length) out.push({ leader: i, name: u.name, can: ok });
    });
    return out;
  }

  function defaults(list) {
    const out = {};
    for (const f of ListGWApp.fielded(list)) {
      if (f.units.length < 2) continue;
      const ix = f.units.map(u => list.units.indexOf(u));
      const leaders = f.units.filter(u => u.attached && u.attached.role === 'leader').map(u => list.units.indexOf(u));
      const body = ix.find(i => !leaders.includes(i));
      for (const l of leaders) out[l] = body;
    }
    return out;
  }

  function groups(list, choice) {
    const joined = {}; // bodyguard -> [leaders]
    for (const [l, b] of Object.entries(choice || {}))
      if (b !== null && b !== undefined && b !== '') (joined[b] = joined[b] || []).push(Number(l));
    const leading = new Set(Object.values(joined).flat());
    const out = [];
    list.units.forEach((u, i) => {
      if (leading.has(i)) return;
      out.push(joined[i] ? [...joined[i], i] : [i]);
    });
    return out;
  }

  const api = { options, defaults, groups };
  if (node) module.exports = api;
  else root.RecordGroups = api;
})(this);
