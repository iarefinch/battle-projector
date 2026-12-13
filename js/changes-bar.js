/**
 * The bar shown on editing pages while this browser holds unsaved changes (js/drafts.js):
 * how many, Export (download the bundle for tools/apply-changes.js) and Discard all.
 * Fills every <div class="changes-bar"> and updates itself when drafts change.
 */
(function () {
  'use strict';

  function render() {
    document.querySelectorAll('.changes-bar').forEach(host => {
      const n = Drafts.count();
      if (!n) {
        host.innerHTML = '';
        return;
      }
      host.innerHTML = `<div class="changes" role="status">
        <span>${n} unsaved change${n > 1 ? 's' : ''} in this browser${Drafts.persistent ? '' : ' (this browser blocks storage: changes are lost when the page closes)'}.
        The simulator already uses them.</span>
        <span class="row" style="margin:0">
          <button class="btn" data-act="export">Export changes</button>
          <button class="btn" data-act="discard">Discard all</button>
        </span></div>`;
      host.querySelector('[data-act=export]').onclick = () => Drafts.download();
      host.querySelector('[data-act=discard]').onclick = () => {
        if (confirm('Discard every unsaved change in this browser?')) {
          Drafts.clear();
          location.reload();
        }
      };
    });
  }

  window.addEventListener('drafts-changed', render);
  render();
})();
