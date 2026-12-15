/**
 * List builder (editor mode, Armies page → Lists): build or change an army list from the army's
 * datasheets and rules: battle size, detachment, units at their listed sizes, wargear options within
 * their limits, enhancements and warlord on Characters, and leaders joining units they can lead.
 * Points come from the datasheets; the list keeps the 40k app export's shape (js/list-build.js).
 *
 *   ListBuilder.render(el, { army, datasheets, catalogue, list, onSave(list), onCancel() })
 */
const ListBuilder = (() => {
  'use strict';

  const esc = s =>
    String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  const SIZES = [
    { name: 'Combat Patrol', points: 500 },
    { name: 'Incursion', points: 1000 },
    { name: 'Strike Force', points: 2000 },
    { name: 'Onslaught', points: 3000 },
  ];

  function render(el, { army, datasheets, list, onSave, onCancel }) {
    const M = DatasheetModel;
    const sheets = Object.values(datasheets || {}).sort((a, b) => a.name.localeCompare(b.name));
    const ds = u => ListCheck.findDatasheet(u.name, sheets);
    const isChar = d => !!d && (d.keywords || []).some(k => M.same(k, 'Character'));
    const w = list
      ? JSON.parse(JSON.stringify(list))
      : {
          name: `${army.name} list`,
          points: 0,
          faction: army.name,
          detachments: (army.detachments || []).length ? [{ name: army.detachments[0].name, points: army.detachments[0].dp }] : [],
          battleSize: { ...SIZES[2] },
          source: 'builder',
          units: [],
        };
    let leads = ListBuild.leadsOf(w.units);
    const det = () => (army.detachments || []).find(d => w.detachments[0] && M.same(d.name, w.detachments[0].name)) || null;
    const enhancement = name => (det() ? det().enhancements.find(e => M.same(e.name, name)) : null);

    /** Rebuild unit i from its datasheet and settings (keeps imported wargear until it's touched). */
    function rebuild(i, change = {}) {
      const u = w.units[i],
        d = ds(u);
      if (!d) return;
      const b = { ...ListBuild.fromUnit(u, d), ...change };
      const enh = change.enhancements || u.enhancements || [];
      const next = ListBuild.unit(d, {
        size: b.size,
        options: b.options,
        enhancements: enh,
        warlord: change.warlord !== undefined ? change.warlord : u.warlord,
        enhancementPoints: enh.reduce((t, e) => t + ((enhancement(e) || {}).points || 0), 0),
      });
      w.units[i] = { ...next, group: u.group, attached: u.attached, section: u.section };
    }

    function totals() {
      ListBuild.regroup(w.units, leads, sheets);
      // Some units cost more from their Nth copy: price each copy by its place in the list.
      const seen = new Map();
      w.units.forEach(u => {
        const d = ds(u);
        if (!d) return;
        const nth = (seen.get(d) || 0) + 1;
        seen.set(d, nth);
        const base = M.pointsFor(d, u.modelCount || 1, nth);
        const enh = (u.enhancements || []).reduce((t, e) => t + ((enhancement(e) || {}).points || 0), 0);
        if (base !== null) u.points = base + enh;
      });
      w.points = w.units.reduce((t, u) => t + (u.points || 0), 0);
    }

    function unitHtml(u, i) {
      const d = ds(u);
      if (!d)
        return `<div class="bunit"><div class="bhead"><b>${esc(u.name)}</b><span>${u.points} pts</span>
          <button class="btn small danger" data-del="${i}">Remove</button></div><p class="hint">No datasheet typed in yet: kept as imported.</p></div>`;
      const b = ListBuild.fromUnit(u, d);
      const sizes = M.sizes(d);
      const used = new Set(w.units.flatMap((x, j) => (j === i ? [] : x.enhancements || [])).map(M.key));
      const options = (d.options || [])
        .map((o, k) => {
          const types = ListBuild.split(d, b.size);
          const ofType = o.profile ? (types.find(t => M.same(t.profile, o.profile)) || { count: 0 }).count : b.size;
          const max = M.optionLimit(o, b.size, ofType);
          const counts = (b.options[k] || {}).counts || [];
          if (!max) return `<li class="hint">${esc(o.summary)} (not at this size)</li>`;
          const per = o.unique ? 1 : max;
          return `<li>${esc(o.summary)} <span class="hint">(${esc(M.limitText(o))}: ${max} here)</span>
            <span class="bopt">${o.choices
              .map(
                (c, ci) => `<label>${o.choices.length > 1 ? esc(M.choiceText(c)) : 'How many'}
                <input type="number" min="0" max="${per}" value="${counts[ci] || 0}" data-oc="${i}:${k}:${ci}"></label>`,
              )
              .join('')}</span></li>`;
        })
        .join('');
      const canLead = ((d.leader || {}).canLead || []);
      const targets = canLead.length
        ? w.units
            .map((x, j) => ({ x, j }))
            .filter(({ x, j }) => j !== i && canLead.some(c => M.same(c, x.name)) && !Object.entries(leads).some(([l, bi]) => +bi === j && +l !== i))
        : [];
      return `<div class="bunit">
        <div class="bhead"><b>${esc(u.name)}</b><span class="bpts">${u.points} pts</span>
          <button class="btn small danger" data-del="${i}" aria-label="Remove ${esc(u.name)}">Remove</button></div>
        <div class="fields">
          ${
            sizes.length > 1
              ? `<label class="f">Unit size<select data-size="${i}">${sizes
                  .map(s => `<option value="${s.models}" ${s.models === b.size ? 'selected' : ''}>${s.models} models · ${s.points} pts</option>`)
                  .join('')}</select></label>`
              : sizes.length
                ? ''
                : '<p class="hint">No points on this datasheet yet.</p>'
          }
          ${
            isChar(d) && det()
              ? `<label class="f">Enhancement<select data-enh="${i}"><option value="">None</option>${det()
                  .enhancements.filter(e => !used.has(M.key(e.name)))
                  .map(e => `<option ${(u.enhancements || []).some(x => M.same(x, e.name)) ? 'selected' : ''}>${esc(e.name)}</option>`)
                  .join('')}</select></label>`
              : ''
          }
          ${isChar(d) ? `<label class="f check"><input type="radio" name="warlord" data-wl="${i}" ${u.warlord ? 'checked' : ''}> Warlord</label>` : ''}
          ${
            canLead.length
              ? `<label class="f">Leads<select data-lead="${i}"><option value="">On its own</option>${targets
                  .map(({ x, j }) => `<option value="${j}" ${+leads[i] === j && leads[i] !== undefined ? 'selected' : ''}>${esc(x.name)} (#${j + 1})</option>`)
                  .join('')}</select></label>`
              : ''
          }
        </div>
        ${options ? `<ul class="bopts">${options}</ul>` : ''}
        <p class="hint">${esc((u.models.length ? u.models : [{ count: 1, name: u.name, wargear: u.wargear }]).map(m => `${m.count} ${m.name}: ${m.wargear.map(g => `${g.count > 1 ? g.count + '× ' : ''}${g.name}`).join(', ')}`).join(' · '))}</p>
      </div>`;
    }

    function draw() {
      totals();
      const limit = w.battleSize && w.battleSize.points;
      const r = ListCheck.check(w, { army, datasheets: sheets });
      el.innerHTML = `<div class="panel builder">
        <h3>${list ? 'Edit list' : 'Build a list'}</h3>
        <div class="fields">
          <label class="f wide">List name<input id="b-name" value="${esc(w.name)}"></label>
          <label class="f">Battle size<select id="b-size">${SIZES.map(
            s => `<option value="${s.name}" ${w.battleSize && w.battleSize.name === s.name ? 'selected' : ''}>${s.name} (${s.points})</option>`,
          ).join('')}</select></label>
          ${
            (army.detachments || []).length
              ? `<label class="f">Detachment<select id="b-det">${army.detachments
                  .map(d => `<option ${w.detachments[0] && M.same(w.detachments[0].name, d.name) ? 'selected' : ''}>${esc(d.name)}</option>`)
                  .join('')}</select></label>`
              : ''
          }
          <label class="f wide">Notes<input id="b-notes" value="${esc(w.notes || '')}" placeholder="optional"></label>
        </div>
        <div class="ptsbar ${limit && w.points > limit ? 'over' : ''}"><span><b>${w.points}</b>${limit ? ` / ${limit}` : ''} pts</span>${
          limit ? `<i style="width:${Math.min(100, Math.round((w.points / limit) * 100))}%"></i>` : ''
        }</div>
        <div class="row"><select id="b-add" aria-label="Unit to add"><option value="">Add a unit…</option>${sheets
          .map(d => `<option value="${esc(d.name)}">${esc(d.name)}${M.sizes(d).length ? ` · from ${M.sizes(d)[0].points} pts` : ''}</option>`)
          .join('')}</select></div>
        ${sheets.length ? '' : '<p class="hint">This army has no datasheets yet: add units on the Units tab first.</p>'}
        <div id="b-units">${w.units.map(unitHtml).join('')}</div>
        ${r.issues.length ? `<ul class="issues">${r.issues.map(x => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}
        <div class="row"><button class="btn pri" id="b-save">Save list</button><button class="btn" id="b-cancel">Cancel</button></div>
      </div>`;
      bind();
    }

    // Redraw on the next frame: a change event can fire while the browser is still moving focus
    // out of the old form, and replacing the form at that moment throws.
    let pending = false;
    const redraw = () => {
      if (pending) return;
      pending = true;
      requestAnimationFrame(() => {
        pending = false;
        draw();
      });
    };
    const at = s => s.split(':').map(Number);
    function bind() {
      const q = s => el.querySelector(s);
      q('#b-name').oninput = e => (w.name = e.target.value);
      q('#b-notes').oninput = e => (e.target.value ? (w.notes = e.target.value) : delete w.notes);
      q('#b-size').onchange = e => {
        w.battleSize = { ...SIZES.find(s => s.name === e.target.value) };
        redraw();
      };
      if (q('#b-det'))
        q('#b-det').onchange = e => {
          const d = army.detachments.find(x => x.name === e.target.value);
          w.detachments = [{ name: d.name, points: d.dp }];
          // Enhancements belong to a detachment: drop ones the new detachment doesn't have.
          w.units.forEach((u, i) => {
            if ((u.enhancements || []).some(x => !enhancement(x))) rebuild(i, { enhancements: u.enhancements.filter(x => enhancement(x)) });
          });
          redraw();
        };
      q('#b-add').onchange = e => {
        const d = sheets.find(x => x.name === e.target.value);
        if (d) w.units.push(ListBuild.unit(d));
        redraw();
      };
      el.querySelectorAll('[data-del]').forEach(
        b =>
          (b.onclick = () => {
            const i = +b.dataset.del;
            w.units.splice(i, 1);
            // Re-index who leads whom.
            const next = {};
            for (const [l, bi] of Object.entries(leads)) {
              if (+l === i || +bi === i) continue;
              next[+l > i ? +l - 1 : +l] = +bi > i ? +bi - 1 : +bi;
            }
            leads = next;
            redraw();
          }),
      );
      el.querySelectorAll('[data-size]').forEach(
        s =>
          (s.onchange = () => {
            rebuild(+s.dataset.size, { size: +s.value });
            redraw();
          }),
      );
      // One count per choice; the build clamps them to the option's limits.
      el.querySelectorAll('[data-oc]').forEach(inp => {
        inp.onchange = () => {
          const [i, k, ci] = at(inp.dataset.oc);
          const u = w.units[i],
            b = ListBuild.fromUnit(u, ds(u));
          const opts = b.options.map(x => ({ counts: (x.counts || []).slice() }));
          opts[k].counts[ci] = Math.max(0, +inp.value || 0);
          rebuild(i, { options: opts });
          redraw();
        };
      });
      el.querySelectorAll('[data-enh]').forEach(
        s =>
          (s.onchange = () => {
            rebuild(+s.dataset.enh, { enhancements: s.value ? [s.value] : [] });
            redraw();
          }),
      );
      el.querySelectorAll('[data-wl]').forEach(
        r =>
          (r.onchange = () => {
            w.units.forEach(u => (u.warlord = false));
            w.units[+r.dataset.wl].warlord = true;
            redraw();
          }),
      );
      el.querySelectorAll('[data-lead]').forEach(
        s =>
          (s.onchange = () => {
            const i = +s.dataset.lead;
            if (s.value === '') delete leads[i];
            else leads[i] = +s.value;
            redraw();
          }),
      );
      q('#b-save').onclick = () => {
        if (!w.name.trim()) return alert('Give the list a name.');
        totals();
        onSave(JSON.parse(JSON.stringify(w)));
      };
      q('#b-cancel').onclick = onCancel;
    }

    draw();
  }

  return { render };
})();
