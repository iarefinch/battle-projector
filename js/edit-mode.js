/**
 * Editor mode: a switch in every page's footer that shows or hides the editing controls (adding and
 * changing rules, armies, units and lists, the replay Builder and Import / export, Align photo).
 * Off by default, remembered in this browser; ?edit=1 / ?edit=0 in a link turns it on or off.
 *
 * It only tidies the pages for people who just want to look: it is not security. Anyone can turn
 * it on, and edits still only reach everyone through an exported bundle or the save service's
 * login (docs/server.md).
 *
 * Marks <html class="editing"> while on (css/base.css hides .edit-only otherwise, and .view-only
 * while on) and fires a window 'edit-mode' event when it changes. Load it after js/site-footer.js.
 */
const EditMode = (() => {
  'use strict';

  const KEY = 'battle-projector-edit';
  const read = () => {
    try {
      return localStorage.getItem(KEY) === '1';
    } catch {
      return false;
    }
  };
  let on = read();
  const asked = new URLSearchParams(location.search).get('edit');
  if (asked === '1' || asked === '0') on = asked === '1';

  function apply() {
    document.documentElement.classList.toggle('editing', on);
    document.querySelectorAll('.edit-switch input').forEach(i => (i.checked = on));
  }

  /** Turn editor mode on or off (remembered in this browser). */
  function set(v) {
    on = !!v;
    try {
      localStorage.setItem(KEY, on ? '1' : '0');
    } catch {}
    apply();
    window.dispatchEvent(new CustomEvent('edit-mode', { detail: { on } }));
  }

  if (asked === '1' || asked === '0') set(on);
  apply();
  document.querySelectorAll('footer.site-footer .site-footer-inner').forEach(f => {
    const p = document.createElement('p');
    p.className = 'edit-switch';
    p.innerHTML = `<label><input type="checkbox" ${on ? 'checked' : ''}> Editor mode</label>
      <span>Shows the tools for changing rules, armies, units, lists and games.</span>`;
    p.querySelector('input').onchange = e => set(e.target.checked);
    f.prepend(p);
  });

  return {
    get on() {
      return on;
    },
    set,
  };
})();
