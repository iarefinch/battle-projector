/**
 * The datasheet form's unit-building sections (docs/datasheet-format.md): unit size and points per
 * size, each model's default wargear, and the wargear options with their limits. Part of the
 * datasheet form (js/unit-editor.js), which hands it the working copy; it redraws itself.
 *
 *   CompositionEditor.mount(el, ds, { changed })   ds is edited in place; changed() after each edit
 */
const CompositionEditor = (() => {
  'use strict';

  const esc = s =>
    String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  const list = (s, sep = ',') =>
    String(s || '')
      .split(sep)
      .map(x => x.trim())
      .filter(Boolean);
  const int = v => (String(v).trim() === '' ? undefined : Math.max(0, Math.round(Number(v)) || 0));

  function mount(el, ds, { changed }) {
    const profiles = () => (ds.profiles || []).map(p => p.name).filter(Boolean);
    const gear = () => DatasheetModel.gearNames(ds).filter(Boolean);
    const comp = () => (ds.composition = ds.composition || { models: [], points: [] });

    function draw() {
      const c = ds.composition || { models: [], points: [] };
      const opts = (sel, extra = '') =>
        extra + profiles().map(n => `<option ${n === sel ? 'selected' : ''}>${esc(n)}</option>`).join('');
      el.innerHTML = `
        <h3>Unit size and points</h3>
        <div class="tablewrap"><table class="stats"><thead><tr><th>Model</th><th>Min</th><th>Max</th><th></th></tr></thead>
        <tbody>${c.models
          .map(
            (m, i) => `<tr><td><select data-cm="${i}" data-k="profile" aria-label="Model">${opts(m.profile)}</select></td>
          <td><input data-cm="${i}" data-k="min" value="${esc(m.min)}" inputmode="numeric" aria-label="Min"></td>
          <td><input data-cm="${i}" data-k="max" value="${esc(m.max)}" inputmode="numeric" aria-label="Max"></td>
          <td><button class="btn small" data-delcm="${i}" aria-label="Remove">×</button></td></tr>`,
          )
          .join('')}</tbody></table></div>
        <button class="btn small" id="addcm">+ Model type in the unit</button>
        <div class="tablewrap"><table class="stats"><thead><tr><th>Unit size (models)</th><th>Points</th><th>From unit #</th><th></th></tr></thead>
        <tbody>${c.points
          .map(
            (p, i) => `<tr><td><input data-cp="${i}" data-k="models" value="${esc(p.models)}" inputmode="numeric" aria-label="Models"></td>
          <td><input data-cp="${i}" data-k="points" value="${esc(p.points)}" inputmode="numeric" aria-label="Points"></td>
          <td><input data-cp="${i}" data-k="from" value="${esc(p.from ?? '')}" inputmode="numeric" placeholder="1st" aria-label="Price from this copy of the unit"></td>
          <td><button class="btn small" data-delcp="${i}" aria-label="Remove">×</button></td></tr>`,
          )
          .join('')}</tbody></table></div>
        <button class="btn small" id="addcp">+ Unit size</button>
        <p class="hint">How many of each model a unit can have, and the points for each unit size the app offers. If a unit
        costs more from its 3rd copy in a list, add those sizes again with "From unit #" 3.</p>

        <h3>Default wargear</h3>
        <datalist id="gearnames">${gear()
          .map(g => `<option value="${esc(g)}">`)
          .join('')}</datalist>
        <div class="fields">${profiles()
          .map(
            n => `<label class="f wide">${esc(n)}<input data-lo="${esc(n)}" list="gearnames" value="${esc(
              DatasheetModel.loadout(ds, n).join(', '),
            )}" placeholder="weapons and wargear it starts with, comma separated"></label>`,
          )
          .join('')}</div>

        <h3>Wargear options</h3>
        <div id="options">${(ds.options || [])
          .map(
            (o, i) => `<div class="ability">
          <div class="fields">
            <label class="f wide">In your own words<input data-o="${i}" data-k="summary" value="${esc(o.summary)}" placeholder="e.g. One model in every five can swap its gun for a plasma gun"></label>
            <label class="f">Which models<select data-o="${i}" data-k="profile">${opts(o.profile, `<option value="" ${o.profile ? '' : 'selected'}>Any model</option>`)}</select></label>
            <label class="f">Replaces<input data-o="${i}" data-k="replace" list="gearnames" value="${esc((o.replace || []).join(', '))}" placeholder="nothing (adds)"></label>
            <label class="f wide">Choices<input data-o="${i}" data-k="choices" value="${esc((o.choices || []).map(DatasheetModel.choiceText).join('; '))}" placeholder="Plasma gun; Melta gun; Power fist + Pistol"></label>
            <label class="f">1 per … models<input data-o="${i}" data-k="per" value="${esc(o.per ?? '')}" inputmode="numeric" placeholder="any"></label>
            <label class="f">At most<input data-o="${i}" data-k="max" value="${esc(o.max ?? '')}" inputmode="numeric" placeholder="no cap"></label>
            <label class="f wide">Limit at each unit size<input data-o="${i}" data-k="bySize" value="${esc(
              o.bySize ? Object.entries(o.bySize).map(([s, n]) => `${s}:${n}`).join(', ') : '',
            )}" placeholder="e.g. 5:1, 7:2, 10:3 (models:limit)"></label>
            <label class="f check"><input type="checkbox" data-o="${i}" data-k="unique" ${o.unique ? 'checked' : ''}> Each choice only once</label>
          </div>
          <div class="row"><button class="btn small danger" data-delo="${i}">Remove option</button></div></div>`,
          )
          .join('')}</div>
        <button class="btn small" id="addo">+ Wargear option</button>
        <p class="hint">Choices are separated by ";" and a choice of several items joined with "+". Limits: "1 per … models"
        scales with the unit; "Limit at each unit size" sets it per size (it wins over the others); leave all empty if every
        model can take it. "Each choice only once" is for pools of different weapons.</p>`;
      bind();
    }

    function bind() {
      el.querySelectorAll('[data-cm]').forEach(inp => {
        const h = () => {
          const m = comp().models[+inp.dataset.cm],
            k = inp.dataset.k;
          m[k] = k === 'profile' ? inp.value : int(inp.value);
          changed();
        };
        inp.oninput = h;
        inp.onchange = h;
      });
      el.querySelectorAll('[data-cp]').forEach(
        inp =>
          (inp.oninput = () => {
            const p = comp().points[+inp.dataset.cp],
              k = inp.dataset.k,
              v = int(inp.value);
            if (k === 'from' && !(v > 1)) delete p.from;
            else p[k] = v;
            changed();
          }),
      );
      el.querySelectorAll('[data-delcm]').forEach(
        b =>
          (b.onclick = () => {
            comp().models.splice(+b.dataset.delcm, 1);
            draw();
            changed();
          }),
      );
      el.querySelectorAll('[data-delcp]').forEach(
        b =>
          (b.onclick = () => {
            comp().points.splice(+b.dataset.delcp, 1);
            draw();
            changed();
          }),
      );
      el.querySelector('#addcm').onclick = () => {
        comp().models.push({ profile: profiles()[0] || '', min: 1, max: 1 });
        draw();
        changed();
      };
      el.querySelector('#addcp').onclick = () => {
        const last = comp().points[comp().points.length - 1];
        comp().points.push({ models: last ? last.models * 2 : 1, points: last ? last.points * 2 : 0 });
        draw();
        changed();
      };
      el.querySelectorAll('[data-lo]').forEach(
        inp =>
          (inp.oninput = () => {
            const name = inp.dataset.lo,
              g = list(inp.value);
            ds.loadout = (ds.loadout || []).filter(l => l.profile !== name);
            if (g.length) ds.loadout.push({ profile: name, gear: g });
            if (!ds.loadout.length) delete ds.loadout;
            changed();
          }),
      );
      el.querySelectorAll('[data-o]').forEach(inp => {
        const h = () => {
          const o = ds.options[+inp.dataset.o],
            k = inp.dataset.k,
            v = inp.value;
          if (k === 'summary') o.summary = v;
          else if (k === 'profile') v ? (o.profile = v) : delete o.profile;
          else if (k === 'replace') o.replace = list(v);
          else if (k === 'choices') o.choices = list(v, ';').map(c => list(c, '+'));
          else if (k === 'unique') inp.checked ? (o.unique = true) : delete o.unique;
          else if (k === 'bySize') {
            const pairs = list(v)
              .map(p => p.split(':').map(x => Math.round(Number(x))))
              .filter(([s, n]) => s > 0 && n >= 0);
            if (pairs.length) o.bySize = Object.fromEntries(pairs);
            else delete o.bySize;
          } else {
            const n = int(v);
            if (n) o[k] = n;
            else delete o[k];
          }
          changed();
        };
        inp.oninput = h;
        inp.onchange = h;
      });
      el.querySelectorAll('[data-delo]').forEach(
        b =>
          (b.onclick = () => {
            ds.options.splice(+b.dataset.delo, 1);
            if (!ds.options.length) delete ds.options;
            draw();
            changed();
          }),
      );
      el.querySelector('#addo').onclick = () => {
        (ds.options = ds.options || []).push({ summary: '', replace: [], choices: [] });
        draw();
        changed();
      };
    }

    draw();
    return { draw };
  }

  return { mount };
})();
