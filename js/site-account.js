/**
 * Log in / account menu at the end of the link bar (every page). Shown only where the save
 * service runs (our own hosting); on GitHub Pages nothing appears. Needs js/api.js and
 * css/site-account.css, and runs after js/site-nav.js has built the bar.
 */
(function () {
  'use strict';

  const esc = s =>
    String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

  /** The login / password dialog, created once. */
  function dialog() {
    let d = document.getElementById('account-dialog');
    if (d) return d;
    d = document.createElement('dialog');
    d.id = 'account-dialog';
    d.className = 'account-dialog';
    document.body.append(d);
    return d;
  }

  function showLogin() {
    const d = dialog();
    d.innerHTML = `<form method="dialog" class="account-form">
      <h2>Log in</h2>
      <label>Name<input name="name" autocomplete="username" required></label>
      <label>Password<input name="password" type="password" autocomplete="current-password" required></label>
      <p class="account-msg" role="alert"></p>
      <div class="account-acts"><button class="btn" value="cancel" formnovalidate>Cancel</button><button class="btn pri" value="ok">Log in</button></div>
      <p class="hint">Accounts are made by the site's admin.</p></form>`;
    const f = d.querySelector('form');
    f.onsubmit = async e => {
      if (e.submitter && e.submitter.value === 'cancel') return;
      e.preventDefault();
      try {
        await Api.login(f.name.value, f.password.value);
        d.close();
      } catch (err) {
        d.querySelector('.account-msg').textContent = err.message;
      }
    };
    d.showModal();
  }

  function showPassword() {
    const d = dialog();
    d.innerHTML = `<form method="dialog" class="account-form">
      <h2>Change password</h2>
      <input name="username" autocomplete="username" value="${esc(Api.user().name)}" hidden>
      <label>Current password<input name="current" type="password" autocomplete="current-password" required></label>
      <label>New password (10+ characters)<input name="password" type="password" autocomplete="new-password" minlength="10" required></label>
      <p class="account-msg" role="alert"></p>
      <div class="account-acts"><button class="btn" value="cancel" formnovalidate>Cancel</button><button class="btn pri" value="ok">Change</button></div></form>`;
    const f = d.querySelector('form');
    f.onsubmit = async e => {
      if (e.submitter && e.submitter.value === 'cancel') return;
      e.preventDefault();
      try {
        await Api.changePassword(f.current.value, f.password.value);
        d.close();
      } catch (err) {
        d.querySelector('.account-msg').textContent = err.message;
      }
    };
    d.showModal();
  }

  function render() {
    const s = { user: Api.user() };
    // Shows .admin-only links (css/base.css). Tidying only: what must stay private is checked by the service (api/).
    document.documentElement.classList.toggle('admin', !!s.user && s.user.role === 'admin');
    document.querySelectorAll('nav.site-nav .site-nav-inner').forEach(inner => {
      let box = inner.querySelector('.account');
      if (!box) {
        box = document.createElement('span');
        box.className = 'account';
        inner.append(box);
      }
      if (!Api.available()) {
        box.innerHTML = '';
        return;
      }
      box.innerHTML = s.user
        ? `<details class="account-menu"><summary>${esc(s.user.name)}${s.user.role === 'admin' ? ' · admin' : ''}</summary>
            <div class="account-pop"><button data-act="password">Change password</button><button data-act="logout">Log out</button></div></details>`
        : '<button class="account-login" data-act="login">Log in</button>';
      box.querySelectorAll('[data-act]').forEach(
        b =>
          (b.onclick = () => {
            if (b.dataset.act === 'login') showLogin();
            if (b.dataset.act === 'password') showPassword();
            if (b.dataset.act === 'logout') Api.logout().catch(() => {});
          }),
      );
    });
  }

  window.addEventListener('account-changed', render);
  Api.status().then(render);
})();
