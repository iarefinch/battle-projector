/**
 * The datasheet form on the Armies page: basics, model profiles, unit size and points, default
 * wargear and options (js/unit-editor-composition.js), unit rules, weapons (with their rules),
 * abilities (with the rules they grant) and source. Edits a working copy and calls
 * onChange(copy) after every change; saving is the page's job (js/armies-page.js).
 *
 *   UnitEditor.render(el, datasheet, { catalogue, onChange })
 */
const UnitEditor = (() => {
  'use strict';

  const esc = s =>
    String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  const list = s =>
    String(s || '')
      .split(',')
      .map(x => x.trim())
      .filter(Boolean);
  const STATS = [
    ['M', 'M"'],
    ['T', 'T'],
    ['Sv', 'Sv+'],
    ['W', 'W'],
    ['Ld', 'Ld+'],
    ['OC', 'OC'],
    ['inv', 'Inv+'],
  ];
  const WSTATS = [
    ['range', 'Range"'],
    ['A', 'A'],
    ['skill', 'BS/WS+'],
    ['S', 'S'],
    ['AP', 'AP'],
    ['D', 'D'],
  ];

  /** Number for plain digits, dice text (D6+1) kept as text, blank → undefined. */
  const numOrDice = v => {
    const t = String(v).trim().toUpperCase().replace(/\s+/g, '');
    if (t === '') return undefined;
    return /^-?\d+$/.test(t) ? Number(t) : t;
  };

  /** Marks a number the datasheet needs: css/editor.css highlights it while it's empty. */
  const need = yes => (yes ? 'class="need" placeholder="?"' : '');

  function render(el, original, { catalogue, onChange }) {
    const ds = JSON.parse(JSON.stringify(original));
    ds.profiles = ds.profiles || [];
    ds.weapons = ds.weapons || [];
    ds.abilities = ds.abilities || [];
    ds.rules = ds.rules || [];
    const changed = () => onChange(JSON.parse(JSON.stringify(ds)));

    function draw() {
      el.innerHTML = `
        <h3>Basics</h3>
        <div class="fields">
          <label class="f">Name (as in the 40k app)<input data-f="name" value="${esc(ds.name)}"></label>
          <label class="f">Label (2–4 capitals, e.g. MOR)<input data-f="abbr" value="${esc(ds.abbr || '')}" maxlength="4" placeholder="${esc(
            typeof UnitLabels !== 'undefined' ? UnitLabels.abbr({ name: ds.name }) : '',
          )}"></label>
          <label class="f">Other names<input data-f="aliases" value="${esc((ds.aliases || []).join(', '))}" placeholder="comma separated"></label>
          <label class="f wide">Keywords<input data-f="keywords" value="${esc((ds.keywords || []).join(', '))}" placeholder="Infantry, Battleline, Character…"></label>
          <label class="f">Can lead<input data-f="canLead" value="${esc(((ds.leader || {}).canLead || []).join(', '))}" placeholder="units this character joins"></label>
          <label class="f">Other wargear<input data-f="wargear" value="${esc((ds.wargear || []).join(', '))}" placeholder="non-weapon items, e.g. icons"></label>
        </div>

        <h3>Models</h3>
        <div class="tablewrap"><table class="stats">
          <thead><tr><th>Model</th>${STATS.map(([, l]) => `<th>${l}</th>`).join('')}<th></th></tr></thead>
          <tbody>${ds.profiles
            .map(
              (p, i) => `<tr>
            <td><input data-p="${i}" data-k="name" value="${esc(p.name)}" aria-label="Model name"></td>
            ${STATS.map(([k, l]) => `<td><input ${need(k !== 'inv')} data-p="${i}" data-k="${k}" value="${esc(p[k] ?? '')}" inputmode="numeric" aria-label="${l}"></td>`).join('')}
            <td><button class="btn small" data-delp="${i}" aria-label="Remove ${esc(p.name)}">×</button></td></tr>`,
            )
            .join('')}</tbody>
        </table></div>
        <button class="btn small" id="addp">+ Model type</button>
        <p class="hint">Saves and rolls as the number needed: 3 for 3+. Inv is the invulnerable save (leave blank if none).</p>

        <div id="composition"></div>

        <h3>Unit rules</h3>
        <div id="urules"></div>
        <p class="hint">Rules the whole unit has, e.g. Feel No Pain 5+, Stealth, Deep Strike. Tap a rule to change its value.</p>

        <h3>Weapons</h3>
        <div id="weapons">${ds.weapons
          .map(
            (w, i) => `<div class="weapon">
          <div class="fields">
            <label class="f wide2">Weapon<input data-w="${i}" data-k="name" value="${esc(w.name)}"></label>
            <label class="f">Type<select ${w.type ? '' : 'class="blank"'} data-w="${i}" data-k="type">
              ${w.type ? '' : '<option value="" selected>?</option>'}
              <option value="ranged" ${w.type === 'ranged' ? 'selected' : ''}>Ranged</option>
              <option value="melee" ${w.type === 'melee' ? 'selected' : ''}>Melee</option>
              <option value="wargear">Not a weapon</option></select></label>
            ${WSTATS.map(([k, l]) =>
              k === 'range' && w.type === 'melee'
                ? ''
                : `<label class="f">${l}<input ${need(k !== 'skill' || !DatasheetModel.isTorrent(w))} data-w="${i}" data-k="${k}" value="${esc(w[k] ?? '')}"></label>`,
            ).join('')}
          </div>
          <div class="wrules" data-wr="${i}"></div>
          <div class="row"><button class="btn small danger" data-delw="${i}">Remove weapon</button></div></div>`,
          )
          .join('')}</div>
        <div class="row"><button class="btn small" id="addr">+ Ranged weapon</button><button class="btn small" id="addm">+ Melee weapon</button></div>
        <p class="hint">A and D take numbers or dice (D6, D3+1). AP is 0 or negative (-2). BS/WS 3 means 3+.</p>

        <h3>Abilities</h3>
        <div id="abilities">${ds.abilities
          .map(
            (a, i) => `<div class="ability">
          <div class="fields">
            <label class="f wide">Ability<input data-a="${i}" data-k="name" value="${esc(a.name)}"></label>
            <label class="f wide">What it does, in your own words<textarea data-a="${i}" data-k="summary" placeholder="Short and plain; never copy the rule text">${esc(a.summary)}</textarea></label>
          </div>
          <div class="f-label">Rules it gives the unit</div>
          <div class="arules" data-ar="${i}"></div>
          <div class="row"><button class="btn small danger" data-dela="${i}">Remove ability</button></div></div>`,
          )
          .join('')}</div>
        <button class="btn small" id="adda">+ Ability</button>
        <p class="hint">Leave the text empty to come back to it later. If an ability works like a universal rule (e.g. it gives Feel No Pain 5+), add that rule so the simulator can use it.</p>

        <h3>Source</h3>
        <div class="fields">
          <label class="f">Checked against<input data-s="checked" value="${esc((ds.source || {}).checked || '')}" placeholder="e.g. Warhammer 40,000 app"></label>
          <label class="f">App data version<input data-s="data" value="${esc((ds.source || {}).data || '')}" placeholder="e.g. v1'008"></label>
        </div>`;

      // Basics
      el.querySelectorAll('[data-f]').forEach(
        inp =>
          (inp.oninput = () => {
            const k = inp.dataset.f,
              v = inp.value;
            if (k === 'name') ds.name = v;
            else if (k === 'abbr') {
              // The token label in every replay and simulation (js/unit-labels.js).
              const a = v.toUpperCase().replace(/[^A-Z0-9]/g, '');
              if (a) ds.abbr = a;
              else delete ds.abbr;
            } else if (k === 'canLead') {
              const l = list(v);
              if (l.length) ds.leader = { canLead: l };
              else delete ds.leader;
            } else ds[k] = list(v);
            changed();
          }),
      );
      // Profiles
      el.querySelectorAll('[data-p]').forEach(
        inp =>
          (inp.oninput = () => {
            const p = ds.profiles[+inp.dataset.p],
              k = inp.dataset.k;
            if (k === 'name') p.name = inp.value;
            else {
              const n = numOrDice(inp.value);
              if (n === undefined) delete p[k];
              else p[k] = n;
            }
            changed();
          }),
      );
      el.querySelectorAll('[data-delp]').forEach(
        b =>
          (b.onclick = () => {
            ds.profiles.splice(+b.dataset.delp, 1);
            draw();
            changed();
          }),
      );
      el.querySelector('#addp').onclick = () => {
        const last = ds.profiles[ds.profiles.length - 1] || {}; // same numbers as the model above
        ds.profiles.push({ ...last, name: '' });
        draw();
        changed();
      };
      // Unit size, points, default wargear and options (redrawn with the form, so new models and weapons show)
      CompositionEditor.mount(el.querySelector('#composition'), ds, { changed });
      // Unit rules
      RulePicker.mount(el.querySelector('#urules'), {
        texts: ds.rules,
        catalogue,
        kind: 'unit',
        onChange: t => {
          ds.rules = t;
          changed();
        },
      });
      // Weapons
      el.querySelectorAll('[data-w]').forEach(inp => {
        const handler = () => {
          const w = ds.weapons[+inp.dataset.w],
            k = inp.dataset.k;
          if (k === 'name') w.name = inp.value;
          else if (k === 'type' && inp.value === 'wargear') {
            // An icon or instrument that came in with the weapons: move it to "Other wargear".
            ds.weapons.splice(+inp.dataset.w, 1);
            if (w.name) ds.wargear = [...new Set([...(ds.wargear || []), w.name])];
            draw();
          } else if (k === 'type') {
            w.type = inp.value;
            if (w.type === 'melee') w.range = 0;
            draw();
          } else {
            const n = numOrDice(inp.value);
            if (n === undefined) delete w[k];
            else w[k] = n;
          }
          changed();
        };
        inp.oninput = handler;
        if (inp.tagName === 'SELECT') inp.onchange = handler;
      });
      el.querySelectorAll('[data-wr]').forEach(host => {
        const w = ds.weapons[+host.dataset.wr];
        RulePicker.mount(host, {
          texts: w.keywords || [],
          catalogue,
          kind: 'weapon',
          onChange: t => {
            w.keywords = t;
            changed();
          },
        });
      });
      el.querySelectorAll('[data-delw]').forEach(
        b =>
          (b.onclick = () => {
            ds.weapons.splice(+b.dataset.delw, 1);
            draw();
            changed();
          }),
      );
      el.querySelector('#addr').onclick = () => {
        ds.weapons.push({
          name: '',
          type: 'ranged',
          keywords: [],
        });
        draw();
        changed();
      };
      el.querySelector('#addm').onclick = () => {
        ds.weapons.push({
          name: '',
          type: 'melee',
          range: 0,
          keywords: [],
        });
        draw();
        changed();
      };
      // Abilities
      el.querySelectorAll('[data-a]').forEach(
        inp =>
          (inp.oninput = () => {
            ds.abilities[+inp.dataset.a][inp.dataset.k] = inp.value;
            changed();
          }),
      );
      el.querySelectorAll('[data-ar]').forEach(host => {
        const a = ds.abilities[+host.dataset.ar];
        RulePicker.mount(host, {
          texts: a.rules || [],
          catalogue,
          kind: null,
          onChange: t => {
            if (t.length) a.rules = t;
            else delete a.rules;
            changed();
          },
        });
      });
      el.querySelectorAll('[data-dela]').forEach(
        b =>
          (b.onclick = () => {
            ds.abilities.splice(+b.dataset.dela, 1);
            draw();
            changed();
          }),
      );
      el.querySelector('#adda').onclick = () => {
        ds.abilities.push({ name: '', summary: '' });
        draw();
        changed();
      };
      // Source
      el.querySelectorAll('[data-s]').forEach(
        inp =>
          (inp.oninput = () => {
            ds.source = { ...(ds.source || {}), [inp.dataset.s]: inp.value };
            changed();
          }),
      );
    }

    draw();
  }

  return { render };
})();
