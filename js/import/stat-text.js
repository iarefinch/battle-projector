/**
 * Reads stat lines out of pasted text: the tables in a New Recruit printout (PDF or web page), or any
 * datasheet copied as text. A row is recognised by its shape, so column spacing doesn't matter:
 *
 *   Plague Champion   5"  6  3+  2  6+  2                              model: M T Sv W Ld OC
 *   Plasma gun - standard   24"  1  3+  7  -2  1   Rapid Fire 1        weapon: Range A BS S AP D rules
 *   Power fist   Melee  3  3+  8  -2  2   -
 *
 * Rows pasted one cell per line are put back together first. A heading with points ("Infractors [95 pts]")
 * starts a unit; without headings, a stat line after some weapons does.
 * Ability text in the paste is ignored; "Abilities: …", "Rules: …" and "Keywords: …" lines give names only.
 *
 *   StatText.looksLike(text)   StatText.read(text, { catalogue, army }) → { sheets, notes, faction }
 *
 * Shared by browser and Node (global `StatText`). No DOM.
 */
(function (root) {
  'use strict';

  const node = typeof module === 'object' && module.exports;
  const P = node ? require('./sheet-parts.js') : root.SheetParts;
  const M = node ? require('../datasheet-model.js') : root.DatasheetModel;

  const DICE = '\\d*D\\d+(?:\\s?\\+\\s?\\d+)?|\\d+';
  const SKILL = '\\d\\+|N\\/A|-';
  const MOVE = '\\d+\\+?"|-';
  const RE_STATS = new RegExp(
    `^(.+?)\\s+(${MOVE})\\s+(\\d+)\\s+(\\d\\+)\\s+(\\d+)\\s+(\\d\\+)\\s+(\\d+|-)(?:\\s+(\\d)\\+\\+?\\*?)?(?:\\s+[\\dx.]+ ?mm)?$`, // …, invulnerable save, base size
  );
  const RE_WEAPON = new RegExp(
    `^(.+?)\\s+(\\d+"|Melee|N\\/A)\\s+(${DICE})\\s+(${SKILL})\\s+(\\d+)\\s+(-?\\d+)\\s+(${DICE})(?:\\s+(.*))?$`,
    'i',
  );
  const RE_COSTED =
    /^(?:Char\d+:\s*)?(?:[•*-]\s*)?(?:\d+x\s+)?(.+?)\s*[([]\s*([\d,.'’]+)\s*(?:pts|points)\.?\s*[)\]]/i;
  const RE_CARD = /^[\d,.'’]+ ?pts ([A-Z][A-Z '’&-]+?)(?: x\d+)?$/; // a unit card's title: "150 pts NOISE MARINES"
  const RE_ROSTER = /\((?:Chaos|Imperium|Xenos|Aeldari|Unaligned)\s+-\s+(.+?)\)/i;
  // One table row pasted as one cell per line: the cells after the name.
  const CELLS = {
    weapon: [
      /^(\d+"|Melee|N\/A)$/i,
      new RegExp(`^(${DICE})$`, 'i'),
      new RegExp(`^(${SKILL})$`, 'i'),
      /^\d+$/,
      /^-?\d+$/,
      new RegExp(`^(${DICE})$`, 'i'),
    ],
    stats: [new RegExp(`^(${MOVE})$`), /^\d+$/, /^\d\+$/, /^\d+$/, /^\d\+$/, /^(\d+|-)$/],
  };

  /** Lines tidied for matching: plain quotes and minus signs, single spaces, split cells joined. */
  function tidy(text) {
    const raw = String(text)
      .split(/\r?\n/)
      .map(l =>
        l
          .replace(/[“”″]/g, '"')
          .replace(/[−–—](?=\d|\s*$|\s*\t)/g, '-')
          .replace(/\s+/g, ' ')
          .trim(),
      )
      .filter(Boolean);
    const out = [];
    for (let i = 0; i < raw.length; i++) {
      const row = out.length && Object.values(CELLS).find(c => c.every((re, k) => re.test(raw[i + k] || '')));
      if (row) {
        out[out.length - 1] += ` ${raw.slice(i, i + row.length).join(' ')}`;
        i += row.length - 1;
      } else out.push(raw[i]);
    }
    return out;
  }

  /** "LUCIUS THE ETERNAL" → "Lucius the Eternal": card titles are printed in capitals. */
  const titleCase = s =>
    P.name(s)
      .toLowerCase()
      .replace(/(^|[\s-])(?!(?:of|the|with|and|in)\b)([a-z])/g, (m, a, b) => a + b.toUpperCase());

  const looksLike = text => tidy(text).some(l => RE_STATS.test(l) || RE_WEAPON.test(l));

  function read(text, { catalogue = { rules: [] }, army = null } = {}) {
    const sheets = [];
    const notes = {};
    const inv = new Map(); // datasheet → its invulnerable save, which may be printed before the stat line
    const armyRules = ((army && army.armyRules) || []).map(r => r.name.replace(/\s*\(aura\)$/i, ''));
    let faction = '',
      cur = null, // the unit being read
      titled = false, // it started with a heading
      last = null, // the last weapon, for rules that wrapped onto the next line
      lastRules = ''; // … and its rules as printed

    const start = (name, heading = false) => {
      cur = { name, keywords: [], profiles: [], rules: [], weapons: [], abilities: [] };
      notes[name] = notes[name] || [];
      sheets.push(cur);
      titled = heading;
      last = null;
    };
    /** Names from "Abilities: Leader, Invulnerable Save (4+), Fly" or "Rules: Deep Strike". */
    const addNames = value =>
      value.split(/\s*,\s*/).forEach(x => {
        const n = P.name(x).replace(/\s*[([]x?\d+[)\]]/g, '');
        if (!n) return;
        if (P.isInvulnerable(n)) {
          const r = P.invulnerable(n);
          if (r) inv.set(cur, r.inv);
          else notes[cur.name].push('Has an invulnerable save: type in its value');
          return;
        }
        const r = P.rule(n, catalogue);
        if (r.kind === 'unit') cur.rules.includes(r.text) || cur.rules.push(r.text);
        else if (!r.kind && !armyRules.some(a => M.same(a, n)) && !cur.abilities.some(a => M.same(a.name, n)))
          cur.abilities.push(P.ability(n));
      });

    for (const line of tidy(text)) {
      const w = line.match(RE_WEAPON);
      if (w) {
        if (!cur) start('New unit');
        const melee = /^melee$/i.test(w[2]);
        last = P.weapon(
          w[1],
          melee,
          { RANGE: w[2], A: w[3], SKILL: w[4], S: w[5], AP: w[6], D: w[7], KEYWORDS: w[8] },
          catalogue,
        );
        lastRules = /^[-–—]?$/.test(w[8] || '') ? '' : w[8];
        if (!cur.weapons.some(x => M.same(x.name, last.name) && x.type === last.type)) cur.weapons.push(last);
        continue;
      }
      const s = line.match(RE_STATS);
      if (s) {
        const label = P.modelName(s[1]);
        if (!cur || (!titled && cur.weapons.length)) start(label);
        if (!cur.profiles.some(p => M.same(p.name, label)))
          cur.profiles.push(
            P.profile(label, { M: s[2], T: s[3], SV: s[4], W: s[5], LD: s[6], OC: s[7], INV: s[8] }),
          );
        last = null;
        continue;
      }
      const save = line.match(/(\d)\+\*? invulnerable save|invulnerable save:?\s*\(?(\d)\+/i);
      const names = line.match(/^(abilities|rules|core|keywords|categories)\s*:\s*(.+)$/i);
      const cost = line.match(RE_COSTED);
      const card = line.match(RE_CARD);
      const roster = line.match(RE_ROSTER);
      if (roster && !faction) faction = P.name(roster[1]);
      else if (card) start(titleCase(card[1]), true);
      else if (names && cur) {
        if (/^(keywords|categories)$/i.test(names[1]))
          names[2]
            .split(/\s*,\s*/)
            .forEach(
              k => /^faction:/i.test(k) || cur.keywords.includes(P.name(k)) || cur.keywords.push(P.name(k)),
            );
        else addNames(names[2]);
        last = null;
      } else if (save && cur) inv.set(cur, Number(save[1] || save[2]));
      else if (cost && !roster) start(P.name(cost[1]), true);
      else if (last) {
        // "Anti-Infantry 4+, Ignores" ↵ "Cover, Torrent": rejoin, and accept it only when every part is
        // then a known weapon rule.
        const joined = `${lastRules} ${line}`.trim();
        const all = joined
          .split(/\s*,\s*/)
          .filter(Boolean)
          .map(x => P.rule(x, catalogue));
        if (all.length && all.every(r => r.kind === 'weapon')) {
          lastRules = joined;
          last.keywords = all.map(r => r.text);
          if (last.skill === undefined && M.isTorrent(last)) last.skill = null;
        } else last = null;
      }
    }

    // Headings without any stats under them (sections, the roster's title) aren't units.
    const real = sheets.filter(x => x.profiles.length || x.weapons.length);
    real.forEach(x => {
      if (!x.profiles.length) x.profiles.push({ name: x.name });
      if (inv.has(x)) x.profiles.forEach(p => (p.inv = p.inv || inv.get(x)));
      notes[x.name].push(
        'Unit sizes and points aren’t in the stat tables: type them in, or read the list too',
      );
    });
    return { sheets: real, notes, faction };
  }

  const api = { looksLike, read };
  if (node) module.exports = api;
  else root.StatText = api;
})(this);
