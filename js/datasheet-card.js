/**
 * Datasheet card: a unit's datasheet to read (not edit): points per unit size, model stats,
 * weapons, unit rules and abilities (each rule with its shorthand from the Rules page), what the unit
 * is made of, its default wargear and wargear options, and who it can lead.
 *
 *   DatasheetCard.html(ds, { catalogue, carried })
 *     carried: optional { gearName: count } from an army list; weapons the unit doesn't carry are
 *     dimmed and carried ones show how many.
 *
 * Used on the Armies page (Units tab when not editing, and inside army lists). Needs js/rules.js and
 * js/datasheet-model.js; styles in css/datasheet-card.css.
 */
const DatasheetCard = (() => {
  'use strict';

  const esc = s =>
    String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  const plus = v => (v === undefined || v === null || v === '' ? '–' : `${v}+`);
  const ap = v => (v ? String(v) : '0');
  const M = () => DatasheetModel;

  /** A rule as a chip; its shorthand from the catalogue shows on hover and in the rules key below. */
  function ruleChip(text, catalogue, seen) {
    const r = Rules.parse(text, catalogue);
    const rule = r.id && Rules.byId(catalogue, r.id);
    if (rule) seen.set(rule.id, rule);
    return `<span class="tag rule" title="${esc(rule ? rule.shorthand || rule.summary : 'Not in the rules catalogue')}">${esc(text)}</span>`;
  }

  /** Points per unit size: "5 models · 100 pts | 10 models · 190 pts". */
  function pointsLine(ds) {
    const s = M().sizes(ds);
    if (!s.length) return '<span class="hint">Points not typed in yet</span>';
    const one = x => `${x.models === 1 && s.length === 1 ? '' : `${x.models} models · `}<b>${x.points}</b> pts`;
    const later = M().laterPrices(ds);
    return (
      s.map(x => `<span class="pts">${one(x)}</span>`).join('') +
      (later.length
        ? `<span class="pts later">From unit #${later[0].from}: ${later.map(one).join(', ')}</span>`
        : '')
    );
  }

  function statsTable(ds) {
    const inv = (ds.profiles || []).some(p => p.inv);
    return `<div class="tablewrap"><table class="ds-stats"><thead><tr><th>Model</th><th>M</th><th>T</th><th>Sv</th><th>W</th><th>Ld</th><th>OC</th>${inv ? '<th>Inv</th>' : ''}</tr></thead>
      <tbody>${(ds.profiles || [])
        .map(
          p => `<tr><td>${esc(p.name)}</td><td>${esc(p.M)}"</td><td>${esc(p.T)}</td><td>${plus(p.Sv)}</td><td>${esc(p.W)}</td><td>${plus(p.Ld)}</td><td>${esc(p.OC)}</td>${inv ? `<td>${p.inv ? plus(p.inv) : '–'}</td>` : ''}</tr>`,
        )
        .join('')}</tbody></table></div>`;
  }

  function weaponsTable(ds, catalogue, seen, carried) {
    const rows = type =>
      (ds.weapons || [])
        .filter(w => w.type === type)
        .map(w => {
          const n = carried
            ? Object.entries(carried).find(([g]) => M().same(g, w.name) || M().same(g, M().base(w.name)))
            : null;
          const cls = carried ? (n ? 'carried' : 'unused') : '';
          return `<tr class="${cls}"><td>${n && n[1] > 1 ? `<b>${n[1]}×</b> ` : ''}${esc(w.name)}${
            (w.keywords || []).length
              ? `<div class="wk">${w.keywords.map(k => ruleChip(k, catalogue, seen)).join('')}</div>`
              : ''
          }</td><td>${type === 'melee' ? 'Melee' : `${esc(w.range)}"`}</td><td>${esc(w.A)}</td><td>${plus(w.skill)}</td><td>${esc(w.S)}</td><td>${ap(w.AP)}</td><td>${esc(w.D)}</td></tr>`;
        })
        .join('');
    const r = rows('ranged'),
      m = rows('melee');
    if (!r && !m) return '';
    const head = label => `<tr class="wt"><th>${label}</th><th>Range</th><th>A</th><th>${label === 'Ranged' ? 'BS' : 'WS'}</th><th>S</th><th>AP</th><th>D</th></tr>`;
    return `<div class="tablewrap"><table class="ds-weapons">${r ? `<thead>${head('Ranged')}</thead><tbody>${r}</tbody>` : ''}${
      m ? `<thead>${head('Melee')}</thead><tbody>${m}</tbody>` : ''
    }</table></div>`;
  }

  function composition(ds) {
    const parts = [];
    const ms = M().models(ds);
    if (ms.length)
      parts.push(
        `<p><b>Unit:</b> ${ms.map(m => `${m.min === m.max ? m.min : `${m.min}–${m.max}`} ${esc(m.profile)}`).join(', ')}</p>`,
      );
    if ((ds.loadout || []).length)
      parts.push(
        `<p><b>Equipped with:</b> ${ds.loadout
          .map(l => `${ds.loadout.length > 1 ? `${esc(l.profile)}: ` : ''}${esc(l.gear.join(', '))}`)
          .join('; ')}</p>`,
      );
    if ((ds.options || []).length)
      parts.push(
        `<p><b>Wargear options</b></p><ul class="ds-options">${ds.options
          .map(o => `<li>${esc(o.summary)} <span class="hint">(${esc(M().limitText(o))})</span></li>`)
          .join('')}</ul>`,
      );
    if (ds.leader && (ds.leader.canLead || []).length)
      parts.push(`<p><b>Can lead:</b> ${esc(ds.leader.canLead.join(', '))}</p>`);
    return parts.join('');
  }

  function html(ds, { catalogue, carried } = {}) {
    const seen = new Map();
    const unitRules = (ds.rules || []).map(t => ruleChip(t, catalogue, seen)).join('');
    const abilities = (ds.abilities || [])
      .map(
        a => `<li><b>${esc(a.name)}:</b> ${esc(a.summary)}${
          (a.rules || []).length ? ` ${a.rules.map(t => ruleChip(t, catalogue, seen)).join('')}` : ''
        }</li>`,
      )
      .join('');
    const weapons = weaponsTable(ds, catalogue, seen, carried);
    const key = [...seen.values()]
      .map(r => `<li><b>${esc(r.name)}:</b> ${esc(r.shorthand || r.summary)}</li>`)
      .join('');
    return `<div class="ds-card">
      <div class="ds-points">${pointsLine(ds)}</div>
      ${(ds.keywords || []).length ? `<p class="ds-kw">${ds.keywords.map(k => `<span class="tag">${esc(k)}</span>`).join('')}</p>` : ''}
      ${statsTable(ds)}
      ${weapons}
      ${unitRules ? `<h4>Unit rules</h4><p>${unitRules}</p>` : ''}
      ${abilities ? `<h4>Abilities</h4><ul class="ds-abilities">${abilities}</ul>` : ''}
      ${composition(ds)}
      ${key ? `<details class="ds-key"><summary>What these rules do</summary><ul>${key}</ul></details>` : ''}
      ${ds.source && ds.source.checked ? `<p class="src">Checked against ${esc(ds.source.checked)}${ds.source.data ? `, data ${esc(ds.source.data)}` : ''}</p>` : ''}
    </div>`;
  }

  return { html };
})();
