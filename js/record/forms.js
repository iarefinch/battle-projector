/**
 * Record page: the forms for what happens in a phase.
 *
 *   RecordForms.attack(box, { attacker, target, kind, onApply })
 *       pick a weapon and conditions; shows how many dice to roll and what each roll needs (js/record/attack.js);
 *       players type the counts; onApply({ weapon, counts, damages, mortal, fnpSaved })
 *   RecordForms.charge(box, { charger, target, distance, onApply })   2D6 against the distance
 *   RecordForms.note(box, { units, side, onApply })                    a stratagem or a note
 *
 * Counts follow the dice: hits (with Sustained Hits extras), Lethal Hits that wound automatically, wounds,
 * critical wounds that are Devastating, failed saves, damage per failed save, damage ignored by Feel No Pain.
 */
const RecordForms = (() => {
  'use strict';

  const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  const num = (id, label, help = '') =>
    `<label class="f">${label}${help ? ` <span class="hint">${help}</span>` : ''}<input type="number" min="0" inputmode="numeric" id="${id}"></label>`;
  const val = (box, id) => Math.max(0, Number((box.querySelector(`#${id}`) || {}).value) || 0);
  const plus = n => (n >= 7 ? 'no save' : `${n}+`);

  function attack(box, { attacker, target, kind, onApply }) {
    const type = kind === 'fight' ? 'melee' : 'ranged';
    const list = RecordAttack.weapons(attacker, type);
    if (!list.length) {
      box.innerHTML = `<p class="hint">${esc(attacker.name)} has no ${type} weapons left.</p>`;
      return;
    }
    const conds =
      type === 'ranged'
        ? [
            ['halfRange', 'Within half range'],
            ['stationary', 'Stood still (Heavy)'],
            ['cover', 'Target in cover'],
          ]
        : [['charged', 'Charged this turn (Lance)']];
    box.innerHTML = `<div class="atk-head"><b>${esc(attacker.label)}</b> → <b>${esc(target.label)}</b> <span class="hint">${esc(target.name)}</span></div>
      <label class="f">Weapon <select id="atk-w">${list
        .map(w => `<option value="${esc(w.name)}">${w.count > 1 ? `${w.count}× ` : ''}${esc(w.name)}</option>`)
        .join('')}</select></label>
      <div class="atk-conds">${conds.map(([k, l]) => `<label class="check"><input type="checkbox" data-c="${k}"> ${l}</label>`).join('')}</div>
      <div id="atk-plan" class="atk-plan"></div>
      <div id="atk-counts" class="grid2"></div>
      <div class="row"><button class="btn pri" id="atk-go">Apply</button><span id="atk-msg" class="hint"></span></div>`;

    let p = null;
    const opts = () => Object.fromEntries([...box.querySelectorAll('[data-c]')].map(c => [c.dataset.c, c.checked]));
    function show() {
      p = RecordAttack.plan(attacker, target, box.querySelector('#atk-w').value, opts());
      const steps = [
        `Roll <b>${p.attacks.n !== undefined ? p.attacks.n : esc(p.attacks.dice)}</b> attack${p.attacks.n === 1 ? '' : 's'}`,
        p.hit.auto ? 'They <b>hit automatically</b>' : `Hit on <b>${p.hit.need}+</b>${p.hit.crit < 6 ? ` (critical on ${p.hit.crit}+)` : ''}`,
        `Wound on <b>${p.wound.need}+</b> <span class="hint">S${p.wound.S} vs T${p.wound.T}</span>`,
        p.save.need >= 7 ? `<b>No save</b>` : `Save on <b>${plus(p.save.need)}</b>${p.save.inv && p.save.inv === p.save.need ? ' (invulnerable)' : ''}`,
        `Damage <b>${p.damage.n !== undefined ? p.damage.n : esc(p.damage.dice)}</b> each`,
        ...(p.fnp ? [`Feel No Pain <b>${p.fnp}+</b>`] : []),
      ];
      box.querySelector('#atk-plan').innerHTML = `<ol>${steps.map(s => `<li>${s}</li>`).join('')}</ol>${
        p.notes.length ? `<ul class="atk-notes">${p.notes.map(n => `<li>${esc(n)}</li>`).join('')}</ul>` : ''
      }`;
      box.querySelector('#atk-counts').innerHTML = [
        p.hit.auto ? '' : num('c-hits', 'Hits', p.hit.sustained ? 'with Sustained extras' : ''),
        p.hit.lethal ? num('c-lethal', 'Lethal Hits', 'wound automatically') : '',
        num('c-wounds', 'Wounds', p.hit.lethal ? 'with the Lethal Hits' : ''),
        p.wound.devastating ? num('c-dev', 'Devastating', 'critical wounds: no save') : '',
        p.save.need >= 7 ? '' : num('c-failed', 'Failed saves'),
        p.damage.n === undefined
          ? `<label class="f">Damage rolled <span class="hint">one number per failed save, e.g. 3 1 6</span><input id="c-dmg" inputmode="numeric"></label>`
          : '',
        p.fnp ? num('c-fnp', 'Damage ignored', `Feel No Pain ${p.fnp}+`) : '',
      ].join('');
    }
    box.querySelector('#atk-w').onchange = show;
    box.querySelectorAll('[data-c]').forEach(c => (c.onchange = show));
    show();

    box.querySelector('#atk-go').onclick = () => {
      const wounds = val(box, 'c-wounds');
      const dev = val(box, 'c-dev');
      const failed = p.save.need >= 7 ? Math.max(0, wounds - dev) : val(box, 'c-failed');
      if (failed > wounds) return (box.querySelector('#atk-msg').textContent = 'More failed saves than wounds?');
      let damages;
      if (p.damage.n !== undefined) damages = Array(failed).fill(p.damage.n);
      else {
        damages = (box.querySelector('#c-dmg').value.match(/\d+/g) || []).map(Number);
        if (damages.length !== failed) return (box.querySelector('#atk-msg').textContent = `Type ${failed} damage roll${failed === 1 ? '' : 's'}.`);
      }
      // Devastating Wounds: each is mortal wounds equal to the weapon's Damage (rolled dice: average, rounded up).
      const perDev = p.damage.n !== undefined ? p.damage.n : Math.ceil(damages.reduce((a, b) => a + b, 0) / Math.max(1, damages.length)) || 1;
      onApply({
        weapon: p.weapon,
        counts: { attacks: p.attacks.n, hits: val(box, 'c-hits'), lethal: val(box, 'c-lethal'), wounds, devastating: dev, failed },
        damages,
        mortal: dev * perDev,
        fnpSaved: val(box, 'c-fnp'),
      });
    };
  }

  function charge(box, { charger, target, distance, onApply }) {
    const need = Math.max(2, Math.ceil(distance));
    box.innerHTML = `<div class="atk-head"><b>${esc(charger.label)}</b> charges <b>${esc(target.label)}</b></div>
      <p>${distance.toFixed(1)}" away: needs <b>${need}</b> on 2D6 (to end within 1").</p>
      <div class="grid2">${num('ch-roll', 'Charge roll')}</div>
      <div class="row"><button class="btn pri" id="ch-go">Apply</button></div>
      <p class="hint">If it makes it, drag the unit into base contact.</p>`;
    box.querySelector('#ch-go').onclick = () => {
      const roll = val(box, 'ch-roll');
      onApply({ roll, ok: roll >= need });
    };
  }

  function note(box, { onApply }) {
    box.innerHTML = `<div class="grid2">
        <label class="f">Stratagem <input id="n-strat" placeholder="e.g. Disgustingly Resilient"></label>
        <label class="f">CP <input id="n-cp" type="number" min="0" inputmode="numeric"></label>
      </div>
      <label class="f">Or a note <input id="n-text" placeholder="anything worth remembering"></label>
      <div class="row"><button class="btn pri" id="n-go">Add</button></div>`;
    box.querySelector('#n-go').onclick = () => {
      const s = box.querySelector('#n-strat').value.trim(),
        t = box.querySelector('#n-text').value.trim();
      if (s) onApply({ k: 'strat', name: s, cp: val(box, 'n-cp') });
      else if (t) onApply({ k: 'note', name: t });
    };
  }

  return { attack, charge, note };
})();
