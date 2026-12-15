/**
 * Unit card in the replay viewer: tap a unit on the board or in a roster to see what it is, from the
 * game's army list (models, wargear, warlord, enhancements) with its state at the current moment.
 *
 * Datasheets come from the game's own snapshot (`sides.<side>.snapshot`, js/game-snapshot.js): the
 * datasheets, detachment and rules as they were when the game was played, not today's. A game
 * without one falls back to the army's current detachment rule from the dictionary (BOOK, loaded by
 * js/commentary.js) and says no datasheets were saved with it.
 *
 * The card is built once per selected unit; while the replay plays only the state line changes, so
 * open datasheets and tapped rule tags stay as they are.
 * Uses the viewer's shared state (G, U, sel, F).
 */
function unitEntries(u) {
  const list = G.sides[u.side] && G.sides[u.side].list;
  return ((list && list.units) || []).filter((_, i) => (u.list || []).includes(i));
}

/** "4 of 6 wounds left, 3 models", "Destroyed", … at the current frame. */
function unitState(u) {
  const c = F().units[u.id];
  return !c
    ? 'Not on the table yet'
    : c.w <= 0
      ? 'Destroyed'
      : c.r
        ? 'In reserve'
        : `${c.w} of ${u.w} wounds left${c.m ? `, ${c.m} model${c.m === 1 ? '' : 's'}` : ''}`;
}

/** The datasheets of a game unit's list entries, from the game's snapshot, with what each gains. */
function unitDatasheets(side, entries) {
  const snap = side.snapshot;
  if (!snap || !window.GameSnapshot) return null;
  const parts = entries.map(e => ({ unit: e, ds: GameSnapshot.datasheet(snap, e.name) }));
  const army = snap.army || {};
  const granted = window.Grants ? Grants.forGroup(parts, { army, detachments: army.detachments || [] }) : [];
  return parts.map((p, i) => ({ ...p, granted: granted[i] || [] }));
}

/** The card for the selected unit, or nothing. */
function drawUnitCard() {
  const box = $('#unitcard');
  const u = sel && U[sel];
  box.classList.toggle('hide', !u || view === 'edit');
  if (!u || view === 'edit') {
    box.dataset.unit = '';
    return;
  }
  const state = `${unitState(u)}${u.pts ? ` · ${u.pts} pts` : ''}`;
  if (box.dataset.unit === `${G.meta.id}/${u.id}`) {
    box.querySelector('.uc-state').textContent = state;
    return;
  }
  box.dataset.unit = `${G.meta.id}/${u.id}`;

  const side = G.sides[u.side] || {},
    army = side.faction || '',
    det = side.detachment || '';
  const armyId = window.Dictionary ? Dictionary.slug(army) : '';
  const entries = unitEntries(u);
  const snap = side.snapshot;
  const sheets = unitDatasheets(side, entries);
  const catalogue = snap && GameSnapshot.catalogue(snap);
  // Enhancements and the detachment as on the day, else today's from the dictionary.
  const snapDet = snap && snap.army && (snap.army.detachments || []).find(d => DatasheetModel.same(d.name, det));
  const enhancement = n => {
    const x = snapDet && (snapDet.enhancements || []).find(e => DatasheetModel.same(e.name, n));
    if (x) return { pts: x.points, text: x.effect };
    return BOOK ? BOOK.find(n, { faction: army, detachment: det, kinds: ['enhancement'] }) : null;
  };
  const d = snapDet || (BOOK && det ? BOOK.detachment(army, det) : null);

  const entryHtml = (e, i) => {
    const models = (e.models || []).map(m => `${m.count} ${m.name}`).join(', ');
    const enh = (e.enhancements || [])
      .map(n => {
        const x = enhancement(n);
        return `<li><b>${esc(n)}</b>${x ? ` (${x.pts} pts): ${esc(x.text)}` : ''}</li>`;
      })
      .join('');
    const sheet = sheets && sheets[i];
    const card =
      sheet && sheet.ds
        ? `<details class="uc-ds"${i === 0 ? ' open' : ''}><summary>Datasheet</summary>${DatasheetCard.html(sheet.ds, {
            catalogue,
            carried: ListCheck.carried(e),
            granted: sheet.granted,
            attached: entries.length > 1,
            list: true,
          })}</details>`
        : '';
    // Without a datasheet, at least list the wargear.
    const gear = card
      ? []
      : [...(e.wargear || []), ...(e.models || []).flatMap(m => m.wargear || [])]
          .map(w => w.name)
          .filter((w, k, a) => a.indexOf(w) === k);
    return `<div class="uc-entry"><h4>${esc(e.name)}${e.points ? ` <span class="hint">${e.points} pts</span>` : ''}${
      e.warlord ? ' <span class="uc-badge">Warlord</span>' : ''
    }</h4>
      ${models ? `<p>${esc(models)}</p>` : ''}${gear.length ? `<p class="hint">${esc(gear.join(', '))}</p>` : ''}
      ${enh ? `<ul class="uc-enh">${enh}</ul>` : ''}${card}</div>`;
  };
  const about = snap
    ? sheets && sheets.some(x => x.ds)
      ? `Datasheets and points as they were for this game (saved ${esc(snap.taken)}).${snap.note ? ` ${esc(snap.note)}` : ''}`
      : ''
    : `No datasheets were saved with this game.`;
  box.innerHTML = `<div class="uc-head"><span class="chip" style="background:${col(u.side)}">${esc(u.label)}</span>
    <h3>${esc(u.name)}</h3><button class="btn small" id="uc-close" aria-label="Close unit card">✕</button></div>
    <p class="uc-state">${esc(state)}</p>
    ${entries.length ? entries.map(entryHtml).join('') : '<p class="hint">Not linked to an army list entry.</p>'}
    ${d ? `<p class="uc-det"><b>${esc(army)} · ${esc(d.name)}:</b> ${esc(d.rule.name)}. ${esc(d.rule.effect)}</p>` : ''}
    <p class="hint">${about}
    <a href="armies.html?army=${esc(armyId)}&view=${d && d.id ? 'detachments&det=' + esc(d.id) : 'army'}">${esc(army || 'Army')} rules today ›</a></p>`;
  $('#uc-close').onclick = () => {
    sel = null;
    feedKey = '';
    render();
  };
}
