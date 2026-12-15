/**
 * Armies page (armies.html): choose an army, browse its units and edit a datasheet with
 * js/unit-editor.js. The army's rules and detachments tabs are js/army-view.js. Saves go through js/store.js: to the save service for everyone when logged in,
 * otherwise into this browser until exported.
 * Datasheets can also be read from army lists (js/datasheet-import.js).
 * Also adds new armies and units, and edits an army's name and other names (army.json).
 */
(function () {
  'use strict';

  const $ = s => document.querySelector(s);
  const esc = s =>
    String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  const slug = SheetParts.slug;

  const st = { L: null, faction: '', file: '', work: null, q: '', importing: false };
  const fac = () => st.L.factions[st.faction];

  /** Tag saying where a unit's latest version lives, or '' when it's the repo's. */
  function tagFor(file) {
    const state = st.L.state(path(file)),
      isNew = !fac().fromRepo.has(file);
    if (state === 'draft')
      return `<span class="tag draft">${isNew ? 'New' : 'Changed'}, this browser only</span>`;
    if (state === 'shared')
      return `<span class="tag">${isNew ? 'New' : 'Changed'}, not in the repo yet</span>`;
    return '';
  }
  const savedText = () => (Store.shared() ? 'Saved for everyone' : 'Saved in this browser');
  /** Run a save and report a server problem instead of failing silently. */
  async function attempt(fn) {
    try {
      await fn();
      return true;
    } catch (e) {
      alert(`Couldn't save: ${e.message}`);
      return false;
    }
  }
  const path = file => Library.pathOf(st.faction, file);

  /** The armies in the picker: the listed ones plus the one in the link. */
  const pickable = () => {
    const asked = new URLSearchParams(location.search).get('army');
    return Object.keys(st.L.factions)
      .filter(s => st.L.factions[s].meta && (listed(s) || s === asked || s === st.faction))
      .sort();
  };

  async function reload(keep = true) {
    st.L = await Library.load();
    const slugs = pickable();
    if (!keep || !st.L.factions[st.faction])
      st.faction =
        new URLSearchParams(location.search).get('army') ||
        inPickerOrder(slugs).find(s => (st.L.factions[s].meta.detachments || []).length) ||
        slugs[0] ||
        '';
    if (!st.L.factions[st.faction]) st.faction = slugs[0] || '';
    renderPicker(slugs);
    renderFaction();
    renderList();
    if (st.importing && EditMode.on) return; // keep an open import
    if (st.file && fac() && fac().units[st.file]) open(st.file);
    else renderEmpty();
  }

  // ---------- army ----------

  /**
   * Which armies the picker shows: those with their rules written up, plus armies added in this
   * browser or on the server, or with datasheets. Armies still to write and the fictional test armies
   * are hidden (a link with ?army=<id> still opens them), except in editor mode, which lists every army.
   */
  function listed(s) {
    const f = st.L.factions[s],
      m = f.meta;
    if (EditMode.on || (Object.keys(f.units).length && !m.fictional)) return true;
    return (m.armyRules || []).length > 0 || !!st.L.state(Library.pathOf(s, Library.META));
  }

  // Picker groups in this order (Chaos first for now); the first written-up army opens by default.
  const GROUPS = ['Chaos', 'Imperium', 'Xenos', 'Other', 'Fictional'];
  const groupOf = s => st.L.factions[s].meta.group || (st.L.factions[s].meta.fictional ? 'Fictional' : 'Other');
  const inPickerOrder = slugs =>
    [...slugs].sort(
      (a, b) =>
        GROUPS.indexOf(groupOf(a)) - GROUPS.indexOf(groupOf(b)) ||
        st.L.factions[a].meta.name.localeCompare(st.L.factions[b].meta.name),
    );

  /** The army picker, grouped (Chaos, Imperium, Xenos, Fictional), with what each army has so far. */
  function renderPicker(slugs) {
    const meta = s => st.L.factions[s].meta;
    const groups = [...new Set(slugs.map(groupOf))];
    groups.sort((a, b) => GROUPS.indexOf(a) - GROUPS.indexOf(b));
    $('#faction').innerHTML = groups
      .map(
        g =>
          `<optgroup label="${esc(g)}">${slugs
            .filter(s => (meta(s).group || (meta(s).fictional ? 'Fictional' : 'Other')) === g)
            .sort((a, b) => meta(a).name.localeCompare(meta(b).name))
            .map(s => {
              const m = meta(s),
                n = Object.keys(st.L.factions[s].units).length;
              const nd = (m.detachments || []).length;
              const what = [nd ? `${nd} detachment${nd === 1 ? '' : 's'}` : '', n ? `${n} unit${n === 1 ? '' : 's'}` : '']
                .filter(Boolean)
                .join(', ');
              return `<option value="${esc(s)}" ${s === st.faction ? 'selected' : ''}>${esc(m.name)}${what ? ` · ${what}` : ''}</option>`;
            })
            .join('')}</optgroup>`,
      )
      .join('');
  }

  function renderFaction() {
    const f = fac();
    if (!f) {
      $('#facform').innerHTML = '';
      return;
    }
    const m = f.meta;
    ArmyView.show(m, st.faction, Object.keys(f.units).length, Object.keys(f.lists || {}).length);
    ArmyLists.show({
      L: st.L,
      slug: st.faction,
      fac,
      save: (p, json) => attempt(() => Store.save(p, json)),
      remove: (p, inRepo) => attempt(() => Store.remove(p, inRepo)),
      reload: () => reload(),
      addSheets: list => ImportHandoff.go(st.faction, { list }),
    });
    $('#facform').innerHTML = `<div class="fields">
      <label class="f">Name (as in 40k app exports)<input id="fa-name" value="${esc(m.name)}"></label>
      <label class="f">Other names<input id="fa-aliases" value="${esc((m.aliases || []).join(', '))}" placeholder="comma separated"></label>
      <label class="f wide">Notes<input id="fa-notes" value="${esc(m.notes || '')}"></label></div>
      <div class="row"><button class="btn small" id="fa-save">Save army details</button>
      ${m.fictional ? '<span class="tag fictional">Fictional test army</span>' : ''}</div>`;
    $('#fa-save').onclick = () => {
      const next = {
        ...m,
        name: $('#fa-name').value.trim(),
        aliases: $('#fa-aliases')
          .value.split(',')
          .map(x => x.trim())
          .filter(Boolean),
        notes: $('#fa-notes').value.trim(),
      };
      const { errors } = DatasheetCheck.faction(next);
      if (errors.length) return alert(errors.join('\n'));
      attempt(() => Store.save(path(Library.META), next)).then(reload);
    };
  }

  $('#faction').onchange = () => {
    st.faction = $('#faction').value;
    st.file = '';
    st.importing = false;
    const u = new URL(location.href);
    u.searchParams.set('army', st.faction);
    history.replaceState(null, '', u);
    renderFaction();
    renderList();
    renderEmpty();
  };

  /** An army.json with nothing written up yet. */
  const blankArmy = (id, name, group = '') => ({
    id,
    name,
    group,
    aliases: [],
    source: { checked: new Date().toISOString().slice(0, 10), sources: [], note: 'Army rules and detachments not written up yet.' },
    armyRules: [],
    detachments: [],
  });

  /** Save a file of an army, writing its army.json first if it has none (every army folder needs one). */
  async function saveIn(army, file, json) {
    const f = st.L.factions[army],
      meta = Library.pathOf(army, Library.META);
    if (!f.fromRepo.has(Library.META) && !st.L.state(meta)) await Store.save(meta, blankArmy(army, f.meta.name, f.meta.group));
    await Store.save(Library.pathOf(army, file), json);
  }

  $('#newfaction').onclick = () => {
    const name = prompt('Army name, exactly as in 40k app exports (e.g. Death Guard):');
    if (!name || !name.trim()) return;
    const s = slug(name);
    if (st.L.factions[s] && st.L.factions[s].meta) {
      $('#faction').value = s; // it's in the picker already: go there
      return $('#faction').onchange();
    }
    attempt(() => Store.save(Library.pathOf(s, Library.META), blankArmy(s, name.trim()))).then(ok => {
      if (!ok) return;
      st.faction = s;
      st.file = '';
      reload();
    });
  };

  // ---------- unit list ----------

  /** "5–10 models · from 100 pts" (or what's missing). */
  function unitSummary(ds) {
    const r = DatasheetModel.range(ds),
      sz = DatasheetModel.sizes(ds);
    const models = r ? (r.min === r.max ? `${r.min} model${r.min === 1 ? '' : 's'}` : `${r.min}–${r.max} models`) : '';
    const pts = sz.length ? (sz.length > 1 ? `from ${sz[0].points} pts` : `${sz[0].points} pts`) : 'no points yet';
    return [models, pts].filter(Boolean).join(' · ');
  }

  function renderList() {
    const f = fac();
    if (!f) {
      $('#unitlist').innerHTML = '<li class="hint">No armies yet. Add one.</li>';
      return;
    }
    const q = st.q.toLowerCase();
    const files = Object.keys(f.units)
      .sort((a, b) => f.units[a].name.localeCompare(f.units[b].name))
      .filter(file => !q || f.units[file].name.toLowerCase().includes(q));
    $('#unitlist').innerHTML =
      files
        .map(file => {
          const ds = f.units[file],
            p = path(file);
          const left = DatasheetModel.gaps(ds).length;
          const tag = tagFor(file) + (left ? ' <span class="tag partial">Unfinished</span>' : '');
          return `<li><button data-file="${esc(file)}" aria-current="${file === st.file}">
        <span>${esc(ds.name)} ${tag}</span>
        <span class="sub">${esc(unitSummary(ds))}${left ? ` · ${left} to fill in` : ''}</span></button></li>`;
        })
        .join('') || `<li class="hint">${q ? 'No unit by that name.' : 'No datasheets yet.'}</li>`;
    $('#unitlist')
      .querySelectorAll('[data-file]')
      .forEach(b => (b.onclick = () => open(b.dataset.file, true)));
  }
  $('#q').oninput = e => {
    st.q = e.target.value;
    renderList();
  };

  $('#newunit').onclick = () => {
    if (!fac()) return alert('Add an army first.');
    const name = prompt('Unit name, exactly as in 40k app exports (e.g. Plague Marines):');
    if (!name || !name.trim()) return;
    const file = `${slug(name)}.json`;
    if (fac().units[file]) return alert(`${name} already exists in this army.`);
    const ds = {
      id: `${st.faction}/${slug(name)}`,
      name: name.trim(),
      aliases: [],
      faction: fac().meta.name,
      keywords: [],
      profiles: [{ name: name.trim() }],
      rules: [],
      weapons: [],
      abilities: [],
      source: { checked: '', data: '' },
    };
    attempt(() => saveIn(st.faction, file, DatasheetModel.withStatus(ds))).then(ok => {
      if (!ok) return;
      st.importing = false;
      st.file = file;
      reload();
    });
  };

  // ---------- add datasheets from a list (js/datasheet-import.js) ----------

  function openImport(start) {
    if (!fac()) return alert('Add an army first.');
    st.importing = true;
    st.file = '';
    renderList();
    const close = () => {
      st.importing = false;
      renderEmpty();
    };
    DatasheetImport.open($('#main'), {
      L: st.L,
      slug: st.faction,
      start,
      cancel: close,
      save: (army, { sheets, list }) =>
        attempt(async () => {
          for (const [file, ds] of Object.entries(sheets)) await saveIn(army, file, ds);
          if (!list) return;
          const { warnings, ...keep } = list;
          const base = slug(list.name) || 'list',
            have = st.L.factions[army].lists;
          let id = base;
          for (let n = 2; have[`${Library.LISTS}${id}.json`]; n++) id = `${base}-${n}`;
          await saveIn(army, `${Library.LISTS}${id}.json`, { id, ...keep });
        }),
      done: async ({ slug: army, files, unfinished }) => {
        st.importing = false;
        st.faction = army;
        st.file = unfinished[0] || files[0] || '';
        await reload();
        $('#main').insertAdjacentHTML(
          'afterbegin',
          `<p class="msg ok" role="status">${savedText()}: ${files.length} datasheet${files.length === 1 ? '' : 's'}.${
            unfinished.length
              ? ` ${unfinished.length} still need${unfinished.length === 1 ? 's' : ''} numbers: the blanks are highlighted, and you can save halfway.`
              : ' All of them are ready for the simulator.'
          }</p>`,
        );
        $('#main').scrollIntoView({ behavior: 'smooth', block: 'start' });
      },
    });
    $('#main').scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
  $('#importunits').onclick = () => openImport();
  $('#editunits').onclick = () => EditMode.set(true);

  // ---------- editor ----------

  function renderEmpty() {
    const f = fac();
    if (!f) {
      $('#main').innerHTML = '<p class="hint">Add an army to start.</p>';
      return;
    }
    if (Object.keys(f.units).length) {
      $('#main').innerHTML = '<p class="hint">Pick a unit to see its datasheet.</p>';
      return;
    }
    $('#main').innerHTML = `<h2>No datasheets for ${esc(f.meta.name)} yet</h2>
      <p>The simulator needs a datasheet for every unit in a list. The quickest way is to read them from an army list.</p>
      <div class="row"><button class="btn pri" id="empty-import">Add datasheets from a list</button></div>`;
    $('#empty-import').onclick = () => {
      EditMode.set(true);
      openImport();
    };
  }

  /** Open a unit: its datasheet to read, or the form in editor mode (js/edit-mode.js). */
  function open(file, scroll) {
    st.importing = false;
    st.file = file;
    const f = fac(),
      ds = f.units[file],
      p = path(file),
      inRepo = f.fromRepo.has(file);
    if (!EditMode.on) {
      $('#main').innerHTML = `<div class="unit-head"><h2>${esc(ds.name)}</h2>
        <span>${f.meta.fictional ? '<span class="tag fictional">Fictional</span>' : ''}
        <button class="btn small" id="editone">Edit</button></span></div>
        ${DatasheetCard.html(ds, { catalogue: st.L.rules })}`;
      $('#editone').onclick = () => EditMode.set(true);
      renderList();
      if (scroll && innerWidth < 860) $('#main').scrollIntoView({ behavior: 'smooth', block: 'start' });
      return;
    }
    st.work = JSON.parse(JSON.stringify(ds));
    $('#main').innerHTML = `
      <div class="unit-head"><h2>${esc(ds.name)}</h2>
        <span>${tagFor(file)}
        ${f.meta.fictional ? '<span class="tag fictional">Fictional</span>' : ''}</span></div>
      <div id="form"></div>
      <div id="check"></div>
      <div class="actions row">
        <button class="btn pri" id="save">Save</button>
        ${st.L.state(p) && inRepo ? '<button class="btn" id="undo">Back to the repo version</button>' : ''}
        <button class="btn" id="dl">Download file</button>
        <button class="btn danger" id="del">Delete unit</button>
        <span class="hint" id="saved" aria-live="polite"></span>
      </div>`;
    UnitEditor.render($('#form'), ds, {
      catalogue: st.L.rules,
      onChange: next => {
        st.work = DatasheetModel.withStatus(next); // blanks mark it unfinished instead of blocking the save
        check();
        $('#saved').textContent = 'Not saved yet';
      },
    });
    check();
    $('#save').onclick = save;
    $('#dl').onclick = () => {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(
        new Blob([JSON.stringify(st.work, null, 1) + '\n'], { type: 'application/json' }),
      );
      a.download = file;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    };
    $('#del').onclick = () => {
      if (
        !confirm(
          `Delete ${ds.name}?${inRepo ? ' It will be removed from the repo when the changes are exported and applied.' : ''}`,
        )
      )
        return;
      attempt(() => Store.remove(p, inRepo)).then(() => {
        st.file = '';
        reload();
      });
    };
    if ($('#undo'))
      $('#undo').onclick = () => {
        if (confirm('Drop the changes and go back to the version in the repo?'))
          attempt(() => Store.revert(p)).then(() => reload());
      };
    renderList();
    if (scroll && innerWidth < 860) $('#main').scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  /** Show errors (block saving) and notes (rules unknown or not simulated) for the working copy. */
  function check() {
    const { errors, notes } = DatasheetCheck.datasheet(st.work, st.L.rules);
    $('#check').innerHTML =
      (errors.length
        ? `<div class="msg err"><b>Fix before saving:</b><ul>${errors.map(e => `<li>${esc(e)}</li>`).join('')}</ul></div>`
        : '') +
      (notes.length
        ? `<div class="msg note"><b>Notes:</b><ul>${notes.map(e => `<li>${esc(e)}</li>`).join('')}</ul></div>`
        : '');
    $('#save').disabled = errors.length > 0;
    return errors;
  }

  function save() {
    if (check().length) return;
    const p = path(st.file),
      f = fac();
    const repo = f.fromRepo.has(st.file) && !st.L.state(p) ? JSON.stringify(f.units[st.file]) : null;
    if (repo && repo === JSON.stringify(st.work)) {
      $('#saved').textContent = 'No changes';
      return;
    }
    attempt(() => saveIn(st.faction, st.file, st.work)).then(ok => {
      if (ok)
        reload().then(() => {
          $('#saved').textContent = savedText();
        });
    });
  }

  // Warn before leaving with an edit that hasn't been saved to the browser.
  window.addEventListener('beforeunload', e => {
    if ($('#saved') && $('#saved').textContent === 'Not saved yet') {
      e.preventDefault();
      e.returnValue = '';
    }
  });

  // Editor mode on or off: reopen the unit as a form or as a card.
  window.addEventListener('edit-mode', () => {
    if (!st.L) return;
    if (!EditMode.on) st.importing = false;
    renderPicker(pickable());
    if (st.file && fac() && fac().units[st.file]) open(st.file);
    else if (!st.importing) renderEmpty();
  });

  // Logging in or out changes where saves go and which shared edits are shown.
  window.addEventListener('account-changed', () => reload());

  /** Arriving from the simulator or a list with datasheets to add (?add=1). */
  function startImport() {
    const u = new URL(location.href);
    if (!u.searchParams.has('add')) return;
    u.searchParams.delete('add');
    u.searchParams.delete('edit');
    history.replaceState(null, '', u);
    EditMode.set(true);
    openImport(ImportHandoff.take());
  }

  reload(false).then(startImport).catch(e => {
    $('#main').innerHTML = `<p class="msg err">Couldn't load the library: ${esc(e.message)}</p>`;
  });
})();
