/**
 * Simulator page: the mission settings. Chapter Approved (each side's primary mission and Tactical or
 * Fixed secondaries, from data/missions/<deck>.json) or simple scoring (objectives and kill points).
 *
 *   SimMissionPicker.init(onChange)  load the deck, fill the pickers, show the matching settings
 *   SimMissionPicker.opts()          the `mission` option for SimEngine.play (null for simple scoring)
 *   SimMissionPicker.label()         a short line for the results, e.g. "Battlefield Dominance vs Meatgrinder"
 *
 * Primaries with lines the simulator doesn't play (actions, operation markers) are marked "partly".
 * Markup: #mission, #pria, #prib, #seca, #secb, #battleReady, #mission-ca, #mission-simple in sim.html.
 */
const SimMissionPicker = (() => {
  'use strict';

  const DECK = 'data/missions/chapter-approved-2026-27.json';
  const $ = s => document.querySelector(s);
  const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  let deck = null;

  const partly = p => p.score.some(l => l.sim === false);

  async function init(onChange) {
    try {
      deck = await (await fetch(DECK)).json();
    } catch {
      deck = null; // no deck: simple scoring only
    }
    if (deck) {
      const groups = deck.dispositions
        .map(
          d =>
            `<optgroup label="${esc(d)}">${deck.primaries
              .filter(p => p.disposition === d)
              .map(p => `<option value="${esc(p.id)}" title="${esc(p.summary)}">${esc(p.name)}${partly(p) ? ' (partly)' : ''}</option>`)
              .join('')}</optgroup>`,
        )
        .join('');
      $('#pria').innerHTML = $('#prib').innerHTML = groups;
      $('#prib').value = deck.primaries[1].id;
    } else {
      $('#mission').value = 'simple';
      $('#mission').querySelector('option[value="ca"]').disabled = true;
    }
    const show = () => {
      const ca = $('#mission').value === 'ca';
      $('#mission-ca').classList.toggle('hide', !ca);
      $('#mission-simple').classList.toggle('hide', ca);
      ['a', 'b'].forEach(s => ($(`#pri${s}`).title = ca ? (deck.primaries.find(p => p.id === $(`#pri${s}`).value) || {}).summary || '' : ''));
    };
    ['#mission', '#pria', '#prib', '#seca', '#secb', '#battleReady'].forEach(id =>
      $(id).addEventListener('change', () => {
        show();
        if (onChange) onChange();
      }),
    );
    show();
  }

  function opts() {
    if (!deck || $('#mission').value !== 'ca') return null;
    return {
      deck,
      primary: { a: $('#pria').value, b: $('#prib').value },
      secondary: { a: $('#seca').value, b: $('#secb').value },
      battleReady: $('#battleReady').checked,
    };
  }

  function label() {
    const o = opts();
    if (!o) return 'Simple scoring: objectives and kill points';
    const name = id => deck.primaries.find(p => p.id === id).name;
    return `Chapter Approved: ${name(o.primary.a)} vs ${name(o.primary.b)}`;
  }

  return { init, opts, label };
})();
