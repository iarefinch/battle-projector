/**
 * The pieces every datasheet reader shares: turning printed values ("5\"", "3+", "N/A", "D6+1") into the
 * numbers of docs/datasheet-format.md, tidying names, and matching rule names to the rules catalogue.
 *
 * Only names and numbers pass through here. Rules text in an export is never kept (docs/content-rules.md):
 * abilities arrive as a name marked `todo`, to be written up in our own words.
 *
 * Shared by browser and Node (global `SheetParts`). No DOM.
 */
(function (root) {
  'use strict';

  const node = typeof module === 'object' && module.exports;
  const Rules = node ? require('../rules.js') : root.Rules;
  const M = node ? require('../datasheet-model.js') : root.DatasheetModel;

  /** File name for a unit or army: "Emperor's Children" → "emperors-children". */
  const slug = s =>
    String(s || '')
      .toLowerCase()
      .normalize('NFKD')
      .replace(/[̀-ͯ]/g, '')
      .replace(/['’]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '');

  /** Tidy a name: bullets and arrows off, straight apostrophes, single spaces. */
  const name = s =>
    String(s ?? '')
      .replace(/[➤►▶•◦]/g, '')
      .replace(/[’‘]/g, "'")
      .replace(/\s+/g, ' ')
      .trim();

  /** A weapon's name, its profile written our way: "➤ Plasma gun - standard" → "Plasma gun – standard". */
  const weaponName = s =>
    name(s)
      .replace(/\s*[([]x?\d+[)\]]/g, '') // counts some printouts add: "Boltgun (x3)", "Leader[1]"
      .replace(/\s+[-–—]\s+/g, ' – ');

  /** A name without the copies a printout adds: "Noise Marines (x5)" → "Noise Marines". */
  const uncounted = s => name(s).replace(/\s*\(x\d+\)$/i, '');

  /** Is it the same name, give or take a plural? "Noise Marine" and "Noise Marines". */
  const alike = (a, b) => M.same(String(a).replace(/s\b/gi, ''), String(b).replace(/s\b/gi, ''));

  /** A model row's name without the kit some apps add: "Plague Marine w/ plasma gun" → "Plague Marine". */
  const modelName = s => uncounted(s).split(/\s+w\/\s*/i)[0];

  /** `5"`, `3+`, `20+"`, `-` (cannot move) → a number, or undefined when there's none to read. */
  function number(v, dash) {
    const t = String(v ?? '')
      .replace(/[−–—]/g, '-')
      .trim();
    if (/^-$/.test(t)) return dash;
    const m = t.match(/^-?\d+/);
    return m ? Number(m[0]) : undefined;
  }

  /** Attacks and Damage: 3 → 3, "d6 + 1" → "D6+1". */
  function dice(v) {
    const t = String(v ?? '')
      .replace(/\s+/g, '')
      .toUpperCase();
    if (/^\d+$/.test(t)) return Number(t);
    return /^\d*D\d+(\+\d+)?$/.test(t) ? t : undefined;
  }

  /** Drop keys whose value couldn't be read, so they show up as gaps. */
  const compact = o => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined));

  /** A model's stat line from printed values ({ M, T, SV, W, LD, OC }, any letter case). */
  function profile(label, stats) {
    const s = Object.fromEntries(Object.entries(stats).map(([k, v]) => [k.toUpperCase(), v]));
    const inv = number(s.INV ?? s.INVSV ?? s.INSV);
    return compact({
      name: modelName(label),
      M: number(s.M, 0),
      T: number(s.T),
      Sv: number(s.SV),
      W: number(s.W),
      Ld: number(s.LD),
      OC: number(s.OC, 0),
      inv: inv || undefined,
    });
  }

  /**
   * A rule written the catalogue's way ("anti-infantry 4+" → "Anti-Infantry 4+"), with its kind.
   * Unknown text comes back as it is, with kind null.
   */
  function rule(text, catalogue) {
    const t = name(text)
      .replace(/^\[|\]$/g, '')
      .trim();
    const r = Rules.parse(t, catalogue);
    if (!r.id) return { text: t, kind: null };
    const known = Rules.byId(catalogue, r.id);
    const keyword = r.keyword && r.keyword.replace(/(^|[\s-])([a-z])/g, (m, a, b) => a + b.toUpperCase());
    return { text: Rules.format(known, { value: r.value, keyword }), kind: known.appliesTo };
  }

  /** "Anti-Infantry 4+, rapid fire 1" → the weapon's rules, tidied; "-" means none. */
  const weaponRules = (text, catalogue) =>
    String(text ?? '')
      .split(',')
      .map(x => name(x))
      .filter(x => x && !/^[-–—]$/.test(x))
      .map(x => rule(x, catalogue).text);

  /** A weapon profile from printed values ({ Range, A, BS or WS, S, AP, D, Keywords }). */
  function weapon(label, melee, stats, catalogue) {
    const s = Object.fromEntries(Object.entries(stats).map(([k, v]) => [k.toUpperCase(), v]));
    const w = {
      name: weaponName(label),
      type: melee ? 'melee' : 'ranged',
      range: melee ? 0 : number(s.RANGE),
      A: dice(s.A),
      skill: number(s.BS ?? s.WS ?? s.SKILL),
      S: number(s.S),
      AP: number(s.AP, 0),
      D: dice(s.D),
      keywords: weaponRules(s.KEYWORDS, catalogue),
    };
    // Torrent weapons never roll to hit: datasheets print N/A, we store null.
    if (w.skill === undefined && M.isTorrent(w)) w.skill = null;
    return compact(w);
  }

  /** The number in an invulnerable save's name or text ("Invulnerable Save (4+*)"), and whether it has conditions. */
  function invulnerable(label, text = '') {
    const m = `${label} ${text}`.match(/(\d)\+/);
    return m
      ? {
          inv: Number(m[1]),
          conditional: /\*/.test(label) || /against|ranged attacks|melee attacks/i.test(text),
        }
      : null;
  }

  /** Is this ability really just the invulnerable save? (also the misspelling "Invunerable") */
  const isInvulnerable = s => /^invuln?erable\s+save/i.test(name(s));

  /** An ability we only know by name: its summary is still to be written. */
  const ability = label => ({ name: name(label).replace(/\s*\[\d+\]$/, ''), summary: '', todo: true });

  const api = {
    slug,
    name,
    uncounted,
    alike,
    weaponName,
    modelName,
    number,
    dice,
    profile,
    weapon,
    rule,
    weaponRules,
    invulnerable,
    isInvulnerable,
    ability,
  };
  if (node) module.exports = api;
  else root.SheetParts = api;
})(this);
