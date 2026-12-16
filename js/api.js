/**
 * Talks to the save service (api/*.php, docs/server.md) from the pages.
 *
 * The service exists only where the site runs on our own hosting. On GitHub Pages (or opened
 * from disk) Api.status() reports `available: false` and the pages keep working without it:
 * edits stay in the browser and games come from the repo.
 *
 *   await Api.status()        → { available, user: { name, role } | null }
 *   Api.user()                → the logged-in user, once status() has run
 *   Api.games / Api.changes / Api.photos …
 * Every write sends the X-Battle-Projector header the service requires.
 */
const Api = (() => {
  'use strict';

  let state = null; // { available, user }
  let pending = null;

  /** One request. Throws an Error with .status and the service's message when it fails. */
  async function call(method, url, body, form) {
    const headers = { 'X-Battle-Projector': '1' };
    if (body !== undefined && !form) headers['Content-Type'] = 'application/json';
    const res = await fetch(`api/${url}`, {
      method,
      headers,
      credentials: 'same-origin',
      cache: 'no-store',
      body: form || (body !== undefined ? JSON.stringify(body) : undefined),
    });
    const isJson = (res.headers.get('content-type') || '').includes('application/json');
    const data = isJson ? await res.json() : null;
    if (!res.ok || !isJson) {
      const err = new Error((data && data.error) || `The save service didn't answer (${res.status}).`);
      err.status = res.status;
      throw err;
    }
    return data;
  }

  /** Is the service here, and who is logged in? Asked once per page, then cached. */
  function status() {
    if (state) return Promise.resolve(state);
    if (!pending) {
      pending = call('GET', 'session.php')
        .then(d => (state = { available: true, user: d.user }))
        .catch(() => (state = { available: false, user: null }));
    }
    return pending;
  }

  function setUser(user) {
    state = { available: true, user };
    window.dispatchEvent(new CustomEvent('account-changed', { detail: user }));
    return user;
  }

  return {
    status,
    user: () => (state ? state.user : null),
    available: () => !!(state && state.available),

    login: async (name, password) => setUser((await call('POST', 'session.php', { name, password })).user),
    logout: async () => setUser((await call('DELETE', 'session.php')).user),
    changePassword: (current, password) =>
      call('POST', 'session.php', { action: 'password', current, password }),

    games: {
      list: () => call('GET', 'games.php').then(d => d.games),
      get: id => call('GET', `games.php?id=${encodeURIComponent(id)}`),
      save: game => call('PUT', 'games.php', game),
      remove: id => call('DELETE', `games.php?id=${encodeURIComponent(id)}`),
    },
    changes: {
      all: () => call('GET', 'changes.php'),
      save: (path, data) => call('PUT', 'changes.php', { path, data }),
      revert: path => call('DELETE', `changes.php?path=${encodeURIComponent(path)}`),
    },
    photos: {
      list: game => call('GET', `photos.php?game=${encodeURIComponent(game)}`).then(d => d.photos),
      /** Upload a Blob as a photo of `game`; returns { file, path } (path goes in a frame's image). */
      upload(game, blob, name) {
        const form = new FormData();
        form.set('game', game);
        form.set('name', name);
        form.set('photo', blob, name);
        return call('POST', 'photos.php', undefined, form);
      },
    },
    changelog: () => call('GET', 'changelog.php'), // admin only
    exportUrl: what => `api/export.php?what=${what}`,
    clearChanges: () => call('POST', 'export.php', { action: 'clear-changes' }),
  };
})();
