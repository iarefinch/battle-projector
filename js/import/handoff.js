/**
 * Carries a list from another page (the simulator, Armies → Lists) to the "Add datasheets" panel on
 * Armies → Units, for one page load in this tab.
 *
 *   ImportHandoff.go(slug, { text } | { list })   opens the panel for that army with the list in it
 *   ImportHandoff.take()                          → { text } | { list } | null, once
 */
const ImportHandoff = (() => {
  'use strict';

  const KEY = 'battle-projector-import';

  function go(slug, what) {
    try {
      sessionStorage.setItem(KEY, JSON.stringify(what));
    } catch {
      /* storage off or full: the panel opens empty and the list can be pasted there */
    }
    location.href = `armies.html?army=${encodeURIComponent(slug)}&view=units&add=1&edit=1`;
  }

  function take() {
    try {
      const raw = sessionStorage.getItem(KEY);
      sessionStorage.removeItem(KEY);
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  }

  return { go, take };
})();
