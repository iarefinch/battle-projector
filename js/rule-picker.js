/**
 * Rule chips with an "add rule" control, for unit rules, weapon keywords and the rules an
 * ability grants. Rules come from the catalogue (js/rules.js); values such as the 4 in
 * "Feel No Pain 4+" are asked for when the rule needs one, and can be changed by tapping the chip.
 *
 *   RulePicker.mount(el, { texts, catalogue, kind: 'unit' | 'weapon' | null, onChange(texts) })
 */
const RulePicker = (() => {
  'use strict';

  const esc = s =>
    String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  const PROMPT = {
    number: 'Value (e.g. 1, 2, D3)',
    roll: 'Roll needed (e.g. 4 for 4+)',
    'keyword+roll': 'Keyword and roll',
  };

  /** Ask for a rule's value (and keyword); returns { value, keyword } or null if cancelled. */
  function askValue(rule, current = {}) {
    if (!rule.param) return {};
    let keyword;
    if (rule.param === 'keyword+roll') {
      keyword = prompt(`${rule.name}: which keyword? (e.g. Infantry)`, current.keyword || '');
      if (!keyword) return null;
    }
    const v = prompt(
      `${rule.name}: ${PROMPT[rule.param === 'keyword+roll' ? 'roll' : rule.param]}`,
      current.value ?? '',
    );
    if (v === null || !String(v).trim()) return null;
    const value = String(v).trim().replace(/\+$/, '');
    return { value: /^\d+$/.test(value) ? +value : value.toUpperCase(), keyword };
  }

  function mount(el, { texts, catalogue, kind, onChange }) {
    let list = (texts || []).slice();
    const rules = () => (catalogue.rules || []).filter(r => !kind || r.appliesTo === kind);

    function render() {
      const chips = list
        .map((t, i) => {
          const p = Rules.parse(t, catalogue);
          const rule = p.id && Rules.byId(catalogue, p.id);
          const editable = rule && rule.param;
          const title = rule ? `${rule.name}: ${rule.summary}` : 'Not in the rules catalogue';
          return `<span class="chip ${p.id ? '' : 'unknown'}" title="${esc(title)}">
          ${editable ? `<button class="edit" data-edit="${i}" aria-label="Change ${esc(t)}">${esc(t)}</button>` : esc(t)}
          <button data-del="${i}" aria-label="Remove ${esc(t)}">×</button></span>`;
        })
        .join('');
      const opts = rules()
        .map(r => `<option value="${esc(r.id)}">${esc(r.name)}${r.param ? '…' : ''}</option>`)
        .join('');
      el.innerHTML = `<div class="chips">${chips || '<span class="hint">None</span>'}
        <span class="picker"><select aria-label="Add a rule"><option value="">+ Add rule</option>${opts}</select></span></div>`;
      el.querySelector('select').onchange = e => {
        const rule = Rules.byId(catalogue, e.target.value);
        if (!rule) return;
        const v = askValue(rule);
        if (v) {
          list.push(Rules.format(rule, v));
          changed();
        } else render();
      };
      el.querySelectorAll('[data-del]').forEach(
        b =>
          (b.onclick = () => {
            list.splice(+b.dataset.del, 1);
            changed();
          }),
      );
      el.querySelectorAll('[data-edit]').forEach(
        b =>
          (b.onclick = () => {
            const i = +b.dataset.edit,
              p = Rules.parse(list[i], catalogue),
              rule = Rules.byId(catalogue, p.id);
            const v = askValue(rule, p);
            if (v) {
              list[i] = Rules.format(rule, v);
              changed();
            }
          }),
      );
    }
    function changed() {
      render();
      onChange(list.slice());
    }
    render();
    return {
      set(t) {
        list = (t || []).slice();
        render();
      },
    };
  }

  return { mount };
})();
