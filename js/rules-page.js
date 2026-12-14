/**
 * Rules page (rules.html), the Weapon & unit rules tab: browse the catalogue (data/rules/rules.json),
 * edit a rule's name, pattern, value type, summary and shorthand, and add new rules. The other tabs and
 * search across everything are js/rules-reference.js. Saves go through js/store.js: for everyone
 * when logged in, otherwise in this browser until exported. Each rule shows how many datasheets use it.
 */
(function () {
  'use strict';

  const $ = s => document.querySelector(s);
  const esc = s =>
    String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  const SIM_LABEL = {
    yes: 'Simulator: applied',
    partial: 'Simulator: in part',
    'not yet': 'Simulator: not yet',
  };
  const PARAM_LABEL = {
    '': 'No value',
    number: 'A number or dice (e.g. Sustained Hits 1)',
    roll: 'A roll (e.g. Feel No Pain 5+)',
    'keyword+roll': 'A keyword and a roll (e.g. Anti-Infantry 4+)',
  };

  const st = { L: null, cat: null, kind: '', q: '', editing: null };

  /** How many datasheets use each rule id (weapon keywords, unit rules and ability rules). */
  function usage() {
    const count = {};
    for (const ds of Object.values(st.L.files)) {
      const ids = new Set();
      const texts = [
        ...(ds.rules || []),
        ...(ds.weapons || []).flatMap(w => w.keywords || []),
        ...(ds.abilities || []).flatMap(a => a.rules || []),
      ];
      texts.forEach(t => {
        const p = Rules.parse(t, st.cat);
        if (p.id) ids.add(p.id);
      });
      ids.forEach(id => {
        count[id] = (count[id] || 0) + 1;
      });
    }
    return count;
  }

  function render() {
    const use = usage();
    const repo = new Map(st.L.repoRules.rules.map(r => [r.id, JSON.stringify(r)]));
    const q = st.q.toLowerCase();
    const shown = st.cat.rules.filter(
      r =>
        (!st.kind || r.appliesTo === st.kind) &&
        (!q || `${r.name} ${r.pattern} ${r.summary} ${r.shorthand || ''}`.toLowerCase().includes(q)),
    );
    const card = r => {
      const changed = repo.get(r.id) !== JSON.stringify(r);
      return `<article class="rule" id="rule-${esc(r.id)}">
        <header><h3>${esc(r.name)}</h3><code>${esc(r.pattern)}</code>
          <span class="acts edit-only"><button class="btn small" data-edit="${esc(r.id)}">Edit</button></span></header>
        <p>${esc(r.summary)}</p>${r.changed ? `<p class="when">${esc(r.changed)}</p>` : ''}
        <div class="meta">
          ${r.shorthand ? `<span class="tag" title="Shorthand">${esc(r.shorthand)}</span>` : ''}
          <span class="tag">${r.appliesTo === 'weapon' ? 'Weapon rule' : 'Unit rule'}</span>
          <span class="tag ${r.sim === 'yes' ? 'yes' : r.sim === 'partial' ? 'partial' : ''}">${esc(SIM_LABEL[r.sim] || SIM_LABEL['not yet'])}</span>
          ${r.example ? `<span class="tag">e.g. ${esc(r.example)}</span>` : ''}
          <span class="tag">Used by ${use[r.id] || 0} datasheet${use[r.id] === 1 ? '' : 's'}</span>
          ${
            changed
              ? st.L.state(st.L.rulesPath) === 'draft'
                ? `<span class="tag draft">${repo.has(r.id) ? 'Changed' : 'New'}, this browser only</span>`
                : `<span class="tag">${repo.has(r.id) ? 'Changed' : 'New'}, not in the repo yet</span>`
              : ''
          }
        </div></article>`;
    };
    const groups = st.kind
      ? [[st.kind, shown]]
      : [
          ['weapon', shown.filter(r => r.appliesTo === 'weapon')],
          ['unit', shown.filter(r => r.appliesTo === 'unit')],
        ];
    $('#list').innerHTML =
      groups
        .map(([k, rs]) =>
          rs.length
            ? `<h2 class="group-title">${k === 'weapon' ? 'Weapon rules' : 'Unit rules'} (${rs.length})</h2>${rs.map(card).join('')}`
            : '',
        )
        .join('') || '<p class="hint">No rules match.</p>';
    $('#list')
      .querySelectorAll('[data-edit]')
      .forEach(b => (b.onclick = () => edit(b.dataset.edit)));
  }

  /** The edit form for one rule (or a new one when id is null). */
  function edit(id) {
    const r = id
      ? st.cat.rules.find(x => x.id === id)
      : {
          id: '',
          name: '',
          pattern: '',
          appliesTo: st.kind || 'unit',
          param: null,
          summary: '',
          sim: 'not yet',
        };
    const isNew = !id;
    const inRepo = id && st.L.repoRules.rules.some(x => x.id === id);
    $('#editor').innerHTML =
      `<section class="panel" aria-label="${isNew ? 'New rule' : `Edit ${esc(r.name)}`}">
      <h2>${isNew ? 'New rule' : `Edit ${esc(r.name)}`}</h2>
      <div class="fields">
        <label class="f">Name<input id="e-name" value="${esc(r.name)}" placeholder="e.g. Feel No Pain"></label>
        <label class="f">Applies to<select id="e-applies">
          <option value="unit" ${r.appliesTo === 'unit' ? 'selected' : ''}>Units</option>
          <option value="weapon" ${r.appliesTo === 'weapon' ? 'selected' : ''}>Weapons</option></select></label>
        <label class="f">Value<select id="e-param">${Object.entries(PARAM_LABEL)
          .map(
            ([k, v]) => `<option value="${k}" ${(r.param || '') === k ? 'selected' : ''}>${esc(v)}</option>`,
          )
          .join('')}</select></label>
        <label class="f">Written as<input id="e-pattern" value="${esc(r.pattern)}" placeholder="e.g. Feel No Pain {n}+"></label>
        <label class="f">Example<input id="e-example" value="${esc(r.example || '')}" placeholder="e.g. Feel No Pain 5+"></label>
        <label class="f wide">What it does, in your own words<textarea id="e-summary" placeholder="Short and plain; never copy the rule text">${esc(r.summary)}</textarea></label>
        <label class="f wide">Shorthand (one line)<input id="e-short" value="${esc(r.shorthand || '')}" placeholder="e.g. Crit hit → auto-wound"></label>
      </div>
      <p class="hint">In “Written as”, use {n} for a number or dice and {k} for a keyword, exactly as the rule appears on datasheets.
      ${isNew ? 'New rules are recorded on units; the simulator applies them once it has learned them.' : `Simulator: ${esc(SIM_LABEL[r.sim] || '')}.`}</p>
      <div id="e-msg"></div>
      <div class="row">
        <button class="btn pri" id="e-save">Save</button>
        <button class="btn" id="e-cancel">Cancel</button>
        ${!isNew && !inRepo ? '<button class="btn danger" id="e-delete">Delete rule</button>' : ''}
        ${inRepo ? '<button class="btn link" id="e-revert">Undo my changes to this rule</button>' : ''}
      </div></section>`;
    // Suggest a pattern from the name and value type while the pattern is untouched.
    let patternTouched = !isNew;
    const suggest = () => {
      if (patternTouched) return;
      const n = $('#e-name').value.trim(),
        p = $('#e-param').value;
      $('#e-pattern').value =
        n + (p === 'number' ? ' {n}' : p === 'roll' ? ' {n}+' : p === 'keyword+roll' ? '-{k} {n}+' : '');
    };
    $('#e-pattern').oninput = () => {
      patternTouched = true;
    };
    $('#e-name').oninput = suggest;
    $('#e-param').onchange = suggest;
    $('#e-cancel').onclick = () => {
      $('#editor').innerHTML = '';
    };
    $('#e-save').onclick = () => save(r, isNew);
    if ($('#e-delete'))
      $('#e-delete').onclick = () => {
        const used = usage()[r.id];
        if (used && !confirm(`${r.name} is used by ${used} datasheet(s). Delete it anyway?`)) return;
        commit({ ...st.cat, rules: st.cat.rules.filter(x => x.id !== r.id) });
        $('#editor').innerHTML = '';
      };
    if ($('#e-revert'))
      $('#e-revert').onclick = () => {
        const orig = st.L.repoRules.rules.find(x => x.id === r.id);
        commit({ ...st.cat, rules: st.cat.rules.map(x => (x.id === r.id ? orig : x)) });
        $('#editor').innerHTML = '';
      };
    $('#editor').scrollIntoView({ behavior: 'smooth', block: 'start' });
    $('#e-name').focus();
  }

  function save(r, isNew) {
    const name = $('#e-name').value.trim();
    const next = {
      ...r,
      id: isNew ? Rules.slug(name) : r.id, // ids never change: the simulator recognises rules by id
      name,
      pattern: $('#e-pattern').value.trim(),
      appliesTo: $('#e-applies').value,
      param: $('#e-param').value || null,
      summary: $('#e-summary').value.trim(),
      shorthand: $('#e-short').value.trim() || undefined,
    };
    if (!next.shorthand) delete next.shorthand;
    const ex = $('#e-example').value.trim();
    if (ex) next.example = ex;
    else delete next.example;
    if (isNew) next.sim = 'not yet';
    const rules = isNew ? [...st.cat.rules, next] : st.cat.rules.map(x => (x.id === r.id ? next : x));
    const cat = { ...st.cat, rules };
    const { errors } = DatasheetCheck.catalogue(cat);
    if (isNew && st.cat.rules.some(x => x.id === next.id))
      errors.push(`A rule with the id "${next.id}" already exists.`);
    if (next.example && Rules.parse(next.example, { rules: [next] }).id !== next.id)
      errors.push("The example doesn't match “Written as”.");
    if (errors.length) {
      $('#e-msg').innerHTML =
        `<div class="msg err"><ul>${errors.map(e => `<li>${esc(e)}</li>`).join('')}</ul></div>`;
      return;
    }
    commit(cat);
    $('#editor').innerHTML = '';
    document.getElementById(`rule-${next.id}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }

  /** Save the catalogue through js/store.js, or drop the change when it matches the repo again. */
  async function commit(cat) {
    try {
      if (JSON.stringify(cat) === JSON.stringify(st.L.repoRules)) await Store.revert(st.L.rulesPath);
      else await Store.save(st.L.rulesPath, cat);
    } catch (e) {
      alert(`Couldn't save: ${e.message}`);
      return;
    }
    st.cat = cat;
    st.L = await Library.load();
    render();
  }

  document.querySelectorAll('.seg [data-kind]').forEach(
    b =>
      (b.onclick = () => {
        st.kind = b.dataset.kind;
        document.querySelectorAll('.seg [data-kind]').forEach(x => x.setAttribute('aria-pressed', x === b));
        render();
      }),
  );
  $('#q').oninput = e => {
    st.q = e.target.value;
    render();
  };
  $('#add').onclick = () => edit(null);
  // Leaving editor mode closes an open form.
  window.addEventListener('edit-mode', e => {
    if (!e.detail.on) $('#editor').innerHTML = '';
  });

  // Logging in or out changes where saves go and which shared edits are shown.
  window.addEventListener('account-changed', () =>
    Library.load().then(L => {
      st.L = L;
      st.cat = JSON.parse(JSON.stringify(L.rules));
      render();
    }),
  );

  Library.load()
    .then(L => {
      st.L = L;
      st.cat = JSON.parse(JSON.stringify(L.rules));
      render();
      const want = location.hash.match(/^#rule-(.+)$/);
      if (want) document.getElementById(`rule-${want[1]}`)?.scrollIntoView();
    })
    .catch(e => {
      $('#list').innerHTML = `<p class="msg err">Couldn't load the rules: ${esc(e.message)}</p>`;
    });
})();
