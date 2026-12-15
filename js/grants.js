/**
 * Grants: what one part of an attached unit gives the others (a leader's ability, a bodyguard's
 * ability, an enhancement), worked out from the `grants` written on abilities (datasheets) and
 * enhancements (army.json). See docs/datasheet-format.md → "Grants".
 *
 *   grants: [{ to, weapons?, rules?, mods?, crit?, unitRules?, note? }]
 *     to:        'unit'      every model of the attached unit, the giver included
 *                'bodyguard' the units being led (not the leaders)
 *                'leader'    the leaders of the unit
 *                'self'      the giver's own unit entry only (enhancements: the bearer)
 *     weapons:   'all' | 'melee' | 'ranged'   which weapons the weapon effects reach
 *     rules:     weapon keywords gained, e.g. ["Lethal Hits"]
 *     mods:      weapon characteristics changed, e.g. { "S": 1, "A": 1 }
 *     crit:      critical hits on this unmodified roll or better (e.g. 5)
 *     unitRules: unit rules gained, e.g. ["Feel No Pain 4+"]
 *     note:      anything else, in our own words, shown with the source
 *   Abilities given to others (unit, bodyguard, leader) only work while the unit is attached.
 *
 *   Grants.forGroup(entries, { army, detachments }) → per entry: [{ ...grant, from }]
 *     entries: [{ unit (list entry), ds (datasheet or null) }] fielded together
 *     from:    { unit, name, kind: 'ability' | 'enhancement' }
 *   Grants.forWeapon(list, weapon) → the grants that reach that weapon
 *
 * Shared by browser and Node (global `Grants`).
 */
(function (root) {
  'use strict';

  const key = s =>
    String(s || '')
      .toLowerCase()
      .replace(/[’']/g, '')
      .replace(/[^a-z0-9]+/g, ' ')
      .trim();
  const TO = ['unit', 'bodyguard', 'leader', 'self'];
  const WEAPONS = ['all', 'melee', 'ranged'];

  const isLeader = u => !!(u && u.attached && u.attached.role === 'leader');

  /** Everything an enhancement grants, looked up in the chosen detachments (or the whole army). */
  function enhancementGrants(name, { army, detachments }) {
    const dets = (detachments && detachments.length ? detachments : (army && army.detachments) || []).filter(Boolean);
    for (const d of dets) {
      const e = (d.enhancements || []).find(x => key(x.name) === key(name));
      if (e) return e.grants || [];
    }
    return [];
  }

  function forGroup(entries, ctx = {}) {
    const out = entries.map(() => []);
    const attached = entries.length > 1;
    const give = (giverIndex, g, from) => {
      const to = g.to || 'self';
      entries.forEach((e, i) => {
        const reach =
          to === 'self'
            ? i === giverIndex
            : attached &&
              (to === 'unit' || (to === 'bodyguard' && !isLeader(e.unit)) || (to === 'leader' && isLeader(e.unit)));
        if (reach) out[i].push({ ...g, from });
      });
    };
    entries.forEach((e, i) => {
      for (const a of (e.ds && e.ds.abilities) || [])
        for (const g of a.grants || []) give(i, g, { unit: e.unit.name, name: a.name, kind: 'ability' });
      for (const n of e.unit.enhancements || [])
        for (const g of enhancementGrants(n, ctx)) give(i, g, { unit: e.unit.name, name: n, kind: 'enhancement' });
    });
    return out;
  }

  /** The grants that reach a weapon (by its type). */
  const forWeapon = (list, weapon) =>
    (list || []).filter(g => (g.rules || g.mods || g.crit) && (!g.weapons || g.weapons === 'all' || g.weapons === weapon.type));

  /** "Biologus Putrifier (Foul Infusion)", or "Daemon Weapon of Nurgle (enhancement)" for a bearer's own. */
  const sourceText = (from, self) =>
    from.kind === 'enhancement' ? `${from.name} (enhancement${self ? '' : ` on ${from.unit}`})` : `${from.unit} (${from.name})`;

  /** One grant in words: "Lethal Hits and critical hits on 5+ on all weapons". */
  function describe(g) {
    const parts = [];
    if ((g.rules || []).length) parts.push(g.rules.join(', '));
    if (g.mods)
      parts.push(
        Object.entries(g.mods)
          .map(([k, v]) => `${v > 0 ? '+' : ''}${v} ${k}`)
          .join(', '),
      );
    if (g.crit) parts.push(`critical hits on ${g.crit}+`);
    const weapons = parts.length ? ` on ${g.weapons === 'melee' ? 'melee' : g.weapons === 'ranged' ? 'ranged' : 'all'} weapons` : '';
    const unit = (g.unitRules || []).length ? `${parts.length ? '; ' : ''}${g.unitRules.join(', ')}` : '';
    const note = g.note ? `${parts.length || unit ? '; ' : ''}${g.note}` : '';
    const text = `${parts.join(', ')}${weapons}${unit}${note}`;
    return text.charAt(0).toUpperCase() + text.slice(1);
  }

  /** Check grants written on an ability or enhancement: returns error strings. */
  function check(grants, where) {
    const errors = [];
    if (!Array.isArray(grants)) return [`${where}: grants should be a list`];
    grants.forEach((g, i) => {
      const w = `${where} grant ${i + 1}`;
      if (!TO.includes(g.to)) errors.push(`${w}: "to" should be one of ${TO.join(', ')}`);
      if (g.weapons && !WEAPONS.includes(g.weapons)) errors.push(`${w}: "weapons" should be all, melee or ranged`);
      if (g.crit !== undefined && !(Number.isInteger(g.crit) && g.crit >= 2 && g.crit <= 6))
        errors.push(`${w}: "crit" should be 2–6`);
      for (const [k, v] of Object.entries(g.mods || {}))
        if (!['A', 'S', 'AP', 'D', 'range'].includes(k) || !Number.isFinite(v)) errors.push(`${w}: mods ${k} should be A, S, AP, D or range with a number`);
      if (!g.rules && !g.mods && !g.crit && !g.unitRules && !g.note) errors.push(`${w}: grants nothing`);
    });
    return errors;
  }

  const api = { forGroup, forWeapon, describe, sourceText, check, TO, WEAPONS };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.Grants = api;
})(this);
