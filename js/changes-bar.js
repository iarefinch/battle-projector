/**
 * The bar on editing pages that says where unsaved or unpublished edits are:
 *  - changes kept only in this browser (js/drafts.js): Share with everyone (when logged in),
 *    Export, Discard;
 *  - for admins, shared edits on the save service not yet in the repo: Download for the repo
 *    (a bundle for tools/apply-changes.js) and Clear once applied.
 * Fills every <div class="changes-bar">, and updates when drafts or the login change.
 */
(function () {
  'use strict';

  let serverCount = 0;

  async function refreshServer() {
    const u = Api.user();
    serverCount = 0;
    if (u && u.role === 'admin') {
      try {
        const c = await Api.changes.all();
        serverCount = Object.keys(c.files).length + c.deleted.length;
      } catch (e) {
        /* service down: show browser changes only */
      }
    }
    render();
  }

  function render() {
    document.querySelectorAll('.changes-bar').forEach(host => {
      const n = Drafts.count(),
        user = Api.user();
      let html = '';
      if (n) {
        html += `<div class="changes" role="status">
          <span>${n} change${n > 1 ? 's' : ''} only in this browser${Drafts.persistent ? '' : ' (storage is blocked: lost when the page closes)'}.
          ${user ? 'Share them so everyone gets them.' : 'The simulator here uses them; export to keep them.'}</span>
          <span class="row" style="margin:0">
            ${user ? '<button class="btn" data-act="share">Share with everyone</button>' : ''}
            <button class="btn" data-act="export">Export</button>
            <button class="btn" data-act="discard">Discard</button>
          </span></div>`;
      }
      if (serverCount) {
        html += `<div class="changes shared" role="status">
          <span>${serverCount} shared edit${serverCount > 1 ? 's are' : ' is'} on the server but not in the repo yet.</span>
          <span class="row" style="margin:0">
            <a class="btn" href="${Api.exportUrl('changes')}" download>Download for the repo</a>
            <button class="btn" data-act="clear">Clear (after applying)</button>
          </span></div>`;
      }
      host.innerHTML = html;
      const on = (act, fn) => {
        const b = host.querySelector(`[data-act=${act}]`);
        if (b) b.onclick = fn;
      };
      on('export', () => Drafts.download());
      on('discard', () => {
        if (confirm('Discard every change kept in this browser?')) {
          Drafts.clear();
          location.reload();
        }
      });
      on('share', async () => {
        try {
          await Store.shareDrafts();
          location.reload();
        } catch (e) {
          alert(`Couldn't share: ${e.message}`);
        }
      });
      on('clear', async () => {
        if (
          !confirm(
            'Only clear once the downloaded edits have been applied to the repo and pushed. Clear the shared edits now?',
          )
        )
          return;
        try {
          await Api.clearChanges();
          location.reload();
        } catch (e) {
          alert(e.message);
        }
      });
    });
  }

  window.addEventListener('drafts-changed', render);
  window.addEventListener('account-changed', refreshServer);
  Api.status().then(refreshServer);
})();
