/**
 * Weapon and unit rules (data/rules/rules.json): reading and writing rule text such as "Sustained Hits 1",
 * "Anti-Infantry 4+" or "Feel No Pain 5+" against the catalogue.
 *
 * Each catalogue rule has a `pattern`: literal text plus placeholders
 *   {n}  a number or dice value: 1, 2, D3, D6+1
 *   {k}  a keyword: Infantry, Vehicle, …
 * so the catalogue decides how rules are recognised, and adding a rule there teaches every tool its name.
 *
 * Shared by the pages, the simulator and Node (global `Rules`). No DOM.
 *
 *   Rules.parse('Feel No Pain 4+', catalogue) → { id: 'feel-no-pain', value: 4, text: 'Feel No Pain 4+' }
 *   Rules.format(rule, { value: 4 })          → 'Feel No Pain 4+'
 */
(function (root) {
  'use strict';

  const NUM = '(\\d*\\s*[dD]\\s*\\d+(?:\\s*\\+\\s*\\d+)?|\\d+)'; // 2, D6, 2D3, D6+1
  const KEY = '(.+?)';
  const cache = new WeakMap();

  /** Regular expression for a rule's pattern, with capture groups in placeholder order. */
  function compile(rule) {
    if (cache.has(rule) && cache.get(rule).pattern === rule.pattern) return cache.get(rule);
    const order = [];
    const src = rule.pattern
      .split(/(\{[nk]\})/)
      .map(part => {
        if (part === '{n}') {
          order.push('n');
          return NUM;
        }
        if (part === '{k}') {
          order.push('k');
          return KEY;
        }
        return part
          .replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
          .replace(/\s+/g, '\\s*')
          .replace(/["”″]/g, '["”″]?');
      })
      .join('');
    const out = { pattern: rule.pattern, re: new RegExp(`^${src}$`, 'i'), order };
    cache.set(rule, out);
    return out;
  }

  /** "D6+1" stays text, "4" becomes 4. */
  const value = s => (/^\d+$/.test(s) ? Number(s) : s.replace(/\s+/g, '').toUpperCase());

  /**
   * Read one rule's text. Returns { id, value?, keyword?, text } for a known rule,
   * or { id: null, text } when nothing in the catalogue matches.
   */
  function parse(text, catalogue) {
    const t = String(text).trim().replace(/\s+/g, ' ');
    for (const rule of (catalogue && catalogue.rules) || []) {
      const c = compile(rule),
        m = t.match(c.re);
      if (!m) continue;
      const out = { id: rule.id, text: t };
      c.order.forEach((kind, i) => {
        if (kind === 'n') out.value = value(m[i + 1]);
        else out.keyword = m[i + 1];
      });
      return out;
    }
    return { id: null, text: t };
  }

  /** Write a rule with its value and keyword filled in. */
  function format(rule, { value: v, keyword } = {}) {
    return rule.pattern.replace('{n}', v ?? '').replace('{k}', keyword ?? '');
  }

  const byId = (catalogue, id) => ((catalogue && catalogue.rules) || []).find(r => r.id === id) || null;

  /** Turn a readable name into a catalogue id: "Feel No Pain" → "feel-no-pain". */
  const slug = s =>
    String(s)
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '');

  const api = { parse, format, byId, compile, slug };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.Rules = api;
})(this);
