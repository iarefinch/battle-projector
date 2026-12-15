/**
 * "Add datasheets from a list" (Armies → Units, editor mode): paste or open a list, see what it would
 * add to the army's datasheets, untick what you don't want, save. Reading is js/import/list-reader.js;
 * this file is the panel only.
 *
 *   DatasheetImport.open(el, { L, slug, start, save, done, cancel })
 *     L, slug   the loaded library (js/library.js) and the army the page is on
 *     start     optional { text } or { list } to read straight away (js/import/handoff.js)
 *     save(slug, { sheets: { file: datasheet }, list }) → Promise<boolean>
 *     done({ slug, files, unfinished })   after saving;  cancel()   when closed
 */
const DatasheetImport = (() => {
  'use strict';

  const M = DatasheetModel;
  const esc = s =>
    String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  const s = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
  const today = () => new Date().toISOString().slice(0, 10);

  /** The army a faction name belongs to, or null. */
  function armyFor(L, faction) {
    const hit = Object.entries(L.factions).find(
      ([, f]) => f.meta && [f.meta.name, ...(f.meta.aliases || [])].some(n => faction && M.same(n, faction)),
    );
    return hit ? hit[0] : null;
  }

  /** What saving each datasheet would do: new, filling gaps in yours, or nothing to add. */
  function plan(result, L, slug) {
    const fac = L.factions[slug];
    const list = result.lists[0];
    const source = {
      checked: `Read from a list: ${result.format}, ${today()}`,
      data: (list && list.app && list.app.data) || '',
    };
    return result.sheets.map(sheet => {
      const mine = ListCheck.findDatasheet(sheet.name, fac.units);
      const { ds, added, differs } = mine
        ? SheetDraft.fill(mine, sheet)
        : { ds: sheet, added: [], differs: [] };
      const out = mine ? M.withStatus(ds) : SheetDraft.finish(ds, { slug, faction: fac.meta.name, source });
      const errors = DatasheetCheck.datasheet(out, L.rules).errors;
      const status = !mine ? 'new' : added.length ? 'fill' : 'same';
      return {
        ds: out,
        file: mine
          ? Object.keys(fac.units).find(f => fac.units[f] === mine)
          : `${SheetParts.slug(sheet.name)}.json`,
        status,
        added,
        differs,
        errors,
        gaps: M.gaps(out).length,
        notes: (result.notes[sheet.name] || []).filter(n => !(out.leader && /^Who it can lead/.test(n))),
        // Additions to a datasheet that's already complete are opt-in.
        on: !errors.length && (status === 'new' || (status === 'fill' && M.gaps(mine).length > 0)),
      };
    });
  }

  const STATUS = {
    new: () => 'New',
    fill: r =>
      `Adds to yours: ${r.added.slice(0, 5).join(', ')}${r.added.length > 5 ? ` and ${r.added.length - 5} more` : ''}`,
    same: () => 'Nothing to add to yours',
  };

  function rowHtml(r, i, catalogue) {
    const extra = [
      ...r.errors.map(e => `Needs fixing: ${e}`),
      ...r.differs.map(d => `Yours is kept: ${d}`),
      ...r.notes,
    ];
    return `<div class="imp-row">
      <label class="imp-pick"><input type="checkbox" data-row="${i}" ${r.on ? 'checked' : ''} ${r.status === 'same' ? 'disabled' : ''}>
        <span><b>${esc(r.ds.name)}</b> <span class="tag ${r.gaps ? 'partial' : 'yes'}">${r.gaps ? `${s(r.gaps, 'number')} to fill in` : 'Stats complete'}</span><br>
        <span class="hint">${esc(STATUS[r.status](r))} · ${s((r.ds.profiles || []).length, 'model type')}, ${s(new Set((r.ds.weapons || []).map(w => M.base(w.name))).size, 'weapon')}</span></span></label>
      ${extra.length ? `<ul class="issues">${extra.map(x => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}
      <details><summary>Preview</summary>${DatasheetCard.html(r.ds, { catalogue })}</details></div>`;
  }

  function open(el, { L, slug, start, save, done, cancel }) {
    const lists = Object.values(L.factions[slug].lists || {});
    el.innerHTML = `<h2>Add datasheets from a list</h2>
      <p>Paste an army list, or choose its file. How much gets filled in depends on where it comes from:</p>
      <ul class="imp-formats">
        <li><b>New Recruit, saved as a web page (.html) or JSON</b>: everything with a number. Stat lines, weapons, sizes and points.</li>
        <li><b>New Recruit PDF</b> (its text, copied): stat lines and weapons.</li>
        <li><b>40k app</b>, or New Recruit's plain text: units, models, weapon names and points. You type in the stats.</li>
      </ul>
      <textarea id="imp-text" rows="8" placeholder="Paste a list here" aria-label="Army list"></textarea>
      <div class="row">
        <button class="btn pri" id="imp-read">Read</button>
        <label class="btn imp-file">Choose a file<input type="file" id="imp-file" accept=".html,.htm,.json,.txt,text/html,application/json,text/plain"></label>
        ${
          lists.length
            ? `<select id="imp-saved" aria-label="Use a saved list"><option value="">Use a saved list…</option>${lists
                .map(l => `<option value="${esc(l.id)}">${esc(l.name)}</option>`)
                .join('')}</select>`
            : ''
        }
        <button class="btn" id="imp-cancel">Cancel</button>
      </div>
      <p class="hint">Numbers and names are kept. Games Workshop's rules text isn't: abilities come in by name, for you to
        write up in your own words. Numbers you've already typed in are never overwritten.</p>
      <div id="imp-out" aria-live="polite"></div>`;
    const $ = q => el.querySelector(q);
    const out = $('#imp-out');
    const fail = e => (out.innerHTML = `<p class="msg err">${esc(e.message)}</p>`);

    /** Read with the right army's rules: the list decides the army, whichever one the page is on. */
    function show(readWith) {
      let result, target;
      try {
        result = readWith(L.factions[slug].meta);
        target = armyFor(L, result.faction) || slug;
        if (target !== slug) result = readWith(L.factions[target].meta);
      } catch (e) {
        return fail(e);
      }
      const name = L.factions[target].meta.name;
      const known = !result.faction || armyFor(L, result.faction);
      const rows = plan(result, L, target);
      const list = result.lists[0];
      const listed =
        list && Object.values(L.factions[target].lists || {}).some(l => M.same(l.name, list.name));
      const canSaveList = known && list && !listed && result.format !== 'Saved list';
      out.innerHTML = `<h3>${s(rows.length, 'unit')} for ${esc(name)}</h3>
        <p class="hint">Read as: ${esc(result.format)}.${
          known
            ? ''
            : ` There's no army called "${esc(result.faction)}" here, so these go to ${esc(name)}; change the army at the top if that's wrong.`
        }${result.lists.length > 1 ? ` ${result.lists.length} lists were read; their units are combined.` : ''}</p>
        ${
          result.stats
            ? ''
            : `<p class="msg note">This kind of list has no stats in it. You'll get a datasheet for each unit with its models, weapons and points, and the blanks marked. For the stats too, export the same list from New Recruit as a web page or JSON.</p>`
        }
        ${rows.map((r, i) => rowHtml(r, i, L.rules)).join('')}
        ${canSaveList ? `<label class="imp-pick"><input type="checkbox" id="imp-list" checked><span>Also save the list <b>${esc(list.name)}</b> under ${esc(name)} → Lists</span></label>` : ''}
        <div class="row"><button class="btn pri" id="imp-save"></button><span class="hint" id="imp-msg"></span></div>`;
      const picked = () => rows.filter((r, i) => out.querySelector(`[data-row="${i}"]`).checked);
      const button = $('#imp-save');
      const withList = () => !!(canSaveList && $('#imp-list').checked);
      const label = () => {
        const n = picked().length;
        button.textContent = n
          ? `Save ${s(n, 'datasheet')}`
          : withList()
            ? 'Save the list'
            : 'Nothing picked';
        button.disabled = !n && !withList();
      };
      out.querySelectorAll('input[type=checkbox]').forEach(c => (c.onchange = label));
      label();
      button.onclick = async () => {
        const chosen = picked();
        button.disabled = true;
        $('#imp-msg').textContent = 'Saving…';
        const sheets = Object.fromEntries(chosen.map(r => [r.file, r.ds]));
        if (await save(target, { sheets, list: withList() ? list : null }))
          done({
            slug: target,
            files: chosen.map(r => r.file),
            unfinished: chosen.filter(r => r.gaps).map(r => r.file),
          });
        else {
          $('#imp-msg').textContent = '';
          label();
        }
      };
      if (!start) out.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }

    const readText = (text, name) => show(army => ListReader.read(text, { catalogue: L.rules, army, name }));
    /** "Love_Starnesh_-_1455pts.html" → "Love Starnesh": a web page doesn't hold the list's name. */
    const listName = file =>
      file
        .replace(/\.[a-z]+$/i, '')
        .replace(/[_\s]+/g, ' ')
        .replace(/\s*-?\s*[\d'’,.]+\s*(pts|points)$/i, '')
        .trim();
    const readList = list => show(army => ListReader.fromList(list, { army }));
    $('#imp-read').onclick = () => readText($('#imp-text').value);
    $('#imp-cancel').onclick = cancel;
    $('#imp-file').onchange = async e => {
      const f = e.target.files[0];
      e.target.value = ''; // so the same file can be chosen again
      if (!f) return;
      if (/\.(pdf|rosz?|zip)$/i.test(f.name))
        return fail(
          new Error(
            `${f.name} can't be read directly. Export the list as a web page (.html) or JSON, or copy its text and paste it here.`,
          ),
        );
      readText(await f.text(), listName(f.name));
    };
    if ($('#imp-saved'))
      $('#imp-saved').onchange = e => {
        const l = lists.find(x => x.id === e.target.value);
        if (l) readList(l);
      };
    if (start && start.text) {
      $('#imp-text').value = start.text;
      readText(start.text);
    } else if (start && start.list) readList(start.list);
    start = null;
  }

  return { open };
})();
