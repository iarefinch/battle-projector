/**
 * Armies page (armies.html), Lists tab: an army's saved lists (data/armies/<army>/lists/), each
 * read against the army's datasheets and rules (js/list-check.js): points per unit size, model counts,
 * wargear options, enhancements, warlord, leaders, battle size. Every unit opens its datasheet with
 * the wargear it carries highlighted (js/datasheet-card.js).
 *
 * In editor mode (js/edit-mode.js) lists can be imported from the 40k app or New Recruit (js/import/), built from the
 * datasheets (js/list-builder.js), edited, downloaded and deleted.
 *
 *   ArmyLists.show(ctx)   ctx: { L, slug, fac, save(path, json), remove(path, inRepo), reload(),
 *                           addSheets(list) }
 * URL: armies.html?army=<id>&view=lists[&list=<list id>]
 */
const ArmyLists = (() => {
  'use strict';

  const $ = s => document.querySelector(s);
  const esc = s =>
    String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  const slug = s =>
    String(s || '')
      .toLowerCase()
      .replace(/['’]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'list';
  const st = { ctx: null, open: new URLSearchParams(location.search).get('list') || '', mode: 'view' };
  const file = id => `${Library.LISTS}${id}.json`;
  const lists = () => Object.values((st.ctx && st.ctx.fac().lists) || {}).sort((a, b) => String(a.name).localeCompare(String(b.name)));
  const host = () => $('#view-lists');

  function remember() {
    const u = new URL(location.href);
    if (st.open) u.searchParams.set('list', st.open);
    else u.searchParams.delete('list');
    history.replaceState(null, '', u);
  }

  // The player's own unit order per list, in this browser only (js/list-order.js gives the default).
  const orderKey = list => `bp.listOrder.${st.ctx.slug}.${list.id}`;
  function savedOrder(list) {
    try {
      return JSON.parse(localStorage.getItem(orderKey(list)) || 'null');
    } catch {
      return null;
    }
  }
  function saveOrder(list, keys) {
    try {
      if (keys) localStorage.setItem(orderKey(list), JSON.stringify(keys));
      else localStorage.removeItem(orderKey(list));
    } catch {
      /* storage off: the order just isn't kept */
    }
  }

  /** Check a list against this army's datasheets and rules. */
  const checked = list => ListCheck.check(list, { army: st.ctx.fac().meta, datasheets: st.ctx.fac().units });

  /** "1,490 / 2,000 pts" with a bar. */
  function pointsBar(total, limit) {
    const pct = limit ? Math.min(100, Math.round((total / limit) * 100)) : 0;
    return `<div class="ptsbar ${limit && total > limit ? 'over' : ''}"><span><b>${total.toLocaleString('en')}</b>${
      limit ? ` / ${limit.toLocaleString('en')}` : ''
    } pts</span>${limit ? `<i style="width:${pct}%"></i>` : ''}</div>`;
  }

  const issueCount = r => r.issues.length + r.units.reduce((t, u) => t + u.issues.filter(i => !/^No datasheet/.test(i)).length, 0);
  const missing = r => r.units.filter(u => !u.ds).length;

  // ---------- all lists ----------

  function renderIndex() {
    const ls = lists();
    host().innerHTML = `<div class="row edit-only">
        <button class="btn pri" id="l-build">Build a new list</button>
        <button class="btn" id="l-import">Import a list</button></div>
      ${
        ls.length
          ? `<div class="cards">${ls
              .map(l => {
                const r = checked(l),
                  n = issueCount(r),
                  miss = missing(r);
                return `<div class="card"><h3><a href="?army=${esc(st.ctx.slug)}&view=lists&list=${esc(l.id)}" data-open="${esc(l.id)}">${esc(l.name)}</a></h3>
                ${pointsBar(r.total, r.limit)}
                <p class="when">${esc((l.detachments || []).map(d => d.name).join(', ') || 'No detachment')} · ${(l.units || []).length} units${l.battleSize ? ` · ${esc(l.battleSize.name)}` : ''}</p>
                <p class="when">${n ? `⚠ ${n} thing${n === 1 ? '' : 's'} to look at` : '✓ No problems found'}${miss ? ` · ${miss} unit${miss === 1 ? '' : 's'} without a datasheet yet` : ''}</p>
                ${l.notes ? `<p class="hint">${esc(l.notes)}</p>` : ''}</div>`;
              })
              .join('')}</div>`
          : `<p class="hint">No lists for ${esc(st.ctx.fac().meta.name)} yet.${EditMode.on ? '' : ' Turn on Editor mode (bottom of the page) to import or build one.'}</p>`
      }`;
    host()
      .querySelectorAll('[data-open]')
      .forEach(a =>
        a.addEventListener('click', e => {
          e.preventDefault();
          st.open = a.dataset.open;
          remember();
          render();
          window.scrollTo({ top: $('#views').offsetTop - 8 });
        }),
      );
    $('#l-build').onclick = () => build(null);
    $('#l-import').onclick = renderImport;
  }

  // ---------- one list ----------

  function renderList(list) {
    const r = checked(list);
    const army = st.ctx.fac().meta;
    const dets = (list.detachments || []).map(d => ({ d, rules: (army.detachments || []).find(x => DatasheetModel.same(x.name, d.name)) }));
    const groups = ListGWApp.fielded(list);
    const detRules = dets.map(d => d.rules).filter(Boolean);
    const unitHtml = (x, granted = [], attached = false, badge = '') => {
      const u = x.unit,
        ds = x.ds;
      // Gained from others or from enhancements; what a unit gives with its own abilities doesn't count.
      const gained = granted.filter(g => !(g.from.kind === 'ability' && ds && DatasheetModel.same(g.from.unit, ds.name)));
      const enh = (u.enhancements || [])
        .map(e => {
          const found = dets.map(d => d.rules && d.rules.enhancements.find(k => DatasheetModel.same(k.name, e))).find(Boolean);
          return `<p class="enh"><b>${esc(e)}${found ? ` (${found.points} pts)` : ''}:</b> ${found ? esc(found.effect) : '<span class="hint">not in the chosen detachment</span>'}</p>`;
        })
        .join('');
      const modelsTxt = (u.models || []).length ? u.models.map(m => `${m.count} ${m.name}`).join(', ') : '1 model';
      const ptsOk = x.expected === null || x.expected === undefined || x.expected === u.points;
      return `<details class="lunit ${x.issues.some(i => !/^No datasheet/.test(i)) ? 'warn' : ''}">
        <summary><span class="ln">${esc(u.name)}${badge ? ` <span class="uc-badge">${esc(badge)}</span>` : ''}${
          gained.length ? ` <span class="gained-mark" title="Gains abilities in this list: ${esc(gained.map(g => Grants.describe(g)).join('; '))}">✦</span>` : ''
        }${
          (u.enhancements || []).length ? ' <span class="tag">Enhancement</span>' : ''
        }</span><span class="lm">${esc(modelsTxt)}</span><span class="lp ${ptsOk ? '' : 'bad'}">${u.points} pts</span></summary>
        ${x.issues.length ? `<ul class="issues">${x.issues.map(i => `<li>${esc(i)}</li>`).join('')}</ul>` : ''}
        ${enh}
        ${
          ds
            ? DatasheetCard.html(ds, { catalogue: st.ctx.L.rules, carried: x.carried, granted, attached, list: true })
            : `<p class="hint">Carries: ${esc(Object.entries(x.carried).map(([g, n]) => `${n}× ${g}`).join(', ') || 'nothing listed')}</p>`
        }</details>`;
    };
    let i = 0;
    const fielded = groups.map(g => {
      const xs = g.units.map(() => r.units[i++]);
      return { g, xs, entries: xs.map(x => ({ unit: x.unit, ds: x.ds })) };
    });
    const sorted = ListOrder.sort(fielded, savedOrder(list));
    const body = sorted
      .map(({ g, xs, entries, key }) => {
        // What each part of the unit gains from the others and from enhancements (js/grants.js).
        const gained = Grants.forGroup(entries, { army, detachments: detRules });
        const badge = ListOrder.label(entries);
        const lead = xs.findIndex(x => x.unit.warlord || (x.ds && (x.ds.abilities || []).some(a => /^supreme commander$/i.test(a.name))));
        const inner =
          g.units.length > 1
            ? `<div class="lgroup"><p class="lgroup-name">${esc(g.name)} · ${g.points} pts</p>${xs
                .map((x, k) => unitHtml(x, gained[k], true, k === lead ? badge : ''))
                .join('')}</div>`
            : unitHtml(xs[0], gained[0], false, badge);
        return `<div class="lrow" data-key="${esc(key)}"><span class="lmove"><button type="button" class="btn small" data-mv="-1" aria-label="Move up">↑</button><button type="button" class="btn small" data-mv="1" aria-label="Move down">↓</button></span>${inner}</div>`;
      })
      .join('');
    host().innerHTML = `<p><a href="?army=${esc(st.ctx.slug)}&view=lists" id="l-back">← All ${esc(army.name)} lists</a></p>
      <div class="lhead"><h2>${esc(list.name)}</h2>${pointsBar(r.total, r.limit)}
        <p class="when">${(list.units || []).length} units${list.battleSize ? ` · ${esc(list.battleSize.name)}` : ''}</p>${list.notes ? `<p class="hint">${esc(list.notes)}</p>` : ''}</div>
      ${dets
        .map(({ d, rules }) =>
          rules
            ? `<div class="card"><h3><a href="?army=${esc(st.ctx.slug)}&view=detachments&det=${esc(rules.id)}">${esc(rules.name)}</a> <span class="tag">${rules.dp} DP</span></h3>
              <p><b>${esc(rules.rule.name)}:</b> ${esc(rules.rule.effect)}</p><p class="when">${rules.stratagems.length} stratagems · tap the name for them and the enhancements</p></div>`
            : `<div class="card"><h3>${esc(d.name)}</h3><p class="hint">Not in ${esc(army.name)}'s written-up rules.</p></div>`,
        )
        .join('')}
      ${r.issues.length ? `<ul class="issues">${r.issues.map(x => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}
      <div class="row lorder"><button class="btn small" id="l-arrange" aria-pressed="false">Rearrange units</button>${
        savedOrder(list) ? '<button class="btn small" id="l-reset">Default order</button>' : ''
      }</div>
      <div class="lunits">${body}</div>
      <p class="hint">Tap a unit for its datasheet; the wargear it carries is highlighted. ✦ = gains abilities from another unit or an enhancement.${
        missing(r) ? ` ${missing(r)} unit${missing(r) === 1 ? ' has' : 's have'} no datasheet typed in yet.` : ''
      }</p>
      ${missing(r) ? '<div class="row"><button class="btn pri" id="l-sheets">Add the missing datasheets</button></div>' : ''}
      <div class="row edit-only">
        <button class="btn" id="l-edit">Edit list</button>
        <button class="btn" id="l-dl">Download</button>
        <button class="btn danger" id="l-del">Delete list</button>
      </div>`;
    $('#l-back').onclick = e => {
      e.preventDefault();
      st.open = '';
      remember();
      render();
    };
    arrange(list);
    if ($('#l-sheets')) $('#l-sheets').onclick = () => st.ctx.addSheets(list);
    $('#l-edit').onclick = () => build(list);
    $('#l-dl').onclick = () => {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([JSON.stringify(list, null, 1) + '\n'], { type: 'application/json' }));
      a.download = `${list.id}.json`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    };
    $('#l-del').onclick = async () => {
      if (!confirm(`Delete the list ${list.name}?`)) return;
      const f = st.ctx.fac();
      if (await st.ctx.remove(Library.pathOf(st.ctx.slug, file(list.id)), f.fromRepo.has(file(list.id)))) {
        st.open = '';
        remember();
        st.ctx.reload();
      }
    };
  }

  /** Rearranging: ↑/↓ buttons and dragging (both shown after "Rearrange units"); kept per list. */
  function arrange(list) {
    const box = $('.lunits'),
      btn = $('#l-arrange');
    const keys = () => [...box.querySelectorAll('.lrow')].map(r => r.dataset.key);
    const store = () => {
      saveOrder(list, keys());
      if (!$('#l-reset')) btn.insertAdjacentHTML('afterend', '<button class="btn small" id="l-reset">Default order</button>'), reset();
    };
    const reset = () => {
      const b = $('#l-reset');
      if (b)
        b.onclick = () => {
          saveOrder(list, null);
          renderList(list);
        };
    };
    reset();
    btn.onclick = () => {
      const on = !box.classList.toggle('arranging') ? false : true;
      btn.setAttribute('aria-pressed', on);
      btn.textContent = on ? 'Done' : 'Rearrange units';
      box.querySelectorAll('.lrow').forEach(r => (r.draggable = on));
    };
    box.addEventListener('click', e => {
      const b = e.target.closest('[data-mv]');
      if (!b) return;
      const row = b.closest('.lrow');
      const to = b.dataset.mv === '-1' ? row.previousElementSibling : row.nextElementSibling;
      if (!to) return;
      if (b.dataset.mv === '-1') to.before(row);
      else to.after(row);
      store();
      b.focus();
    });
    let dragged = null;
    box.addEventListener('dragstart', e => {
      dragged = e.target.closest('.lrow');
      if (dragged) dragged.classList.add('dragging');
    });
    box.addEventListener('dragover', e => {
      const over = e.target.closest('.lrow');
      if (!dragged || !over || over === dragged) return;
      e.preventDefault();
      const r = over.getBoundingClientRect();
      if (e.clientY < r.top + r.height / 2) over.before(dragged);
      else over.after(dragged);
    });
    box.addEventListener('dragend', () => {
      if (!dragged) return;
      dragged.classList.remove('dragging');
      dragged = null;
      store();
    });
  }

  // ---------- import and build (editor mode) ----------

  /** A list id not used by another list of this army. */
  function freeId(name, keep) {
    const base = slug(name);
    let id = base,
      n = 2;
    while (id !== keep && st.ctx.fac().lists[file(id)]) id = `${base}-${n++}`;
    return id;
  }

  async function saveList(list, keep) {
    list.id = keep || freeId(list.name);
    delete list.warnings;
    if (await st.ctx.save(Library.pathOf(st.ctx.slug, file(list.id)), list)) {
      st.open = list.id;
      st.mode = 'view';
      remember();
      await st.ctx.reload();
    }
  }

  function renderImport() {
    st.mode = 'import';
    host().innerHTML = `<div class="panel"><h3>Import a list</h3>
      <p class="hint">From the 40k app (your list → Share → copy as text) or New Recruit (JSON, web page source or text). Several 40k app lists at once are fine.</p>
      <textarea id="l-paste" rows="10" placeholder="Paste the export here"></textarea>
      <div class="row"><button class="btn pri" id="l-read">Read</button><button class="btn" id="l-cancel">Cancel</button></div>
      <div id="l-preview"></div></div>`;
    $('#l-cancel').onclick = () => {
      st.mode = 'view';
      render();
    };
    $('#l-read').onclick = () => {
      let read;
      try {
        read = ListReader.lists($('#l-paste').value, { armies: Object.values(st.ctx.L.factions).map(f => f.meta) });
      } catch (e) {
        $('#l-preview').innerHTML = `<p class="msg err">${esc(e.message)}</p>`;
        return;
      }
      const army = st.ctx.fac().meta;
      const mine = l => [army.name, ...(army.aliases || [])].some(n => DatasheetModel.same(n, l.faction));
      $('#l-preview').innerHTML = read.length
        ? read
            .map(
              (l, i) => `<div class="card"><h3>${esc(l.name)}</h3>${pointsBar(l.points || 0, l.battleSize && l.battleSize.points)}
          <p class="when">${esc(l.faction)} · ${(l.units || []).length} units · ${esc((l.detachments || []).map(d => d.name).join(', '))}</p>
          ${(l.warnings || []).length ? `<ul class="issues">${l.warnings.map(w => `<li>${esc(w)}</li>`).join('')}</ul>` : ''}
          ${mine(l) ? `<button class="btn pri" data-save="${i}">Save to ${esc(army.name)}</button>` : `<p class="hint">This is a ${esc(l.faction)} list: open that army to save it there.</p>`}</div>`,
            )
            .join('')
        : '<p class="msg err">No list found in that text.</p>';
      $('#l-preview')
        .querySelectorAll('[data-save]')
        .forEach(b => (b.onclick = () => saveList(read[+b.dataset.save])));
    };
  }

  function build(list) {
    st.mode = 'build';
    ListBuilder.render(host(), {
      army: st.ctx.fac().meta,
      datasheets: st.ctx.fac().units,
      catalogue: st.ctx.L.rules,
      list,
      onSave: next => saveList(next, list && list.id),
      onCancel: () => {
        st.mode = 'view';
        render();
      },
    });
  }

  // ---------- entry ----------

  function render() {
    if (!st.ctx || !st.ctx.fac()) return;
    if (st.mode !== 'view' && EditMode.on) return; // keep an open import or builder
    st.mode = 'view';
    const list = st.open && lists().find(l => l.id === st.open);
    if (list) renderList(list);
    else renderIndex();
  }

  /** Show the lists of the current army (called whenever the army or the library changes). */
  function show(ctx) {
    if (st.ctx && st.ctx.slug !== ctx.slug) {
      st.open = '';
      st.mode = 'view';
      st.ctx = ctx;
      remember();
    }
    st.ctx = ctx;
    render();
  }

  window.addEventListener('edit-mode', e => {
    if (!e.detail.on) st.mode = 'view';
    render();
  });

  return { show, count: () => lists().length };
})();
