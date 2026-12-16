/**
 * Site-wide link bar. Fills every <nav class="site-nav"> on the page from the list below,
 * so the links are defined once for all pages. Marks the current page.
 * Needs css/site-nav.css.
 */
(function () {
  'use strict';

  const REPO = 'https://github.com/iarefinch/battle-projector';
  const LINKS = [
    { label: 'Replays', href: 'index.html' },
    { label: 'Record', href: 'record.html' },
    { label: 'Simulator', href: 'sim.html' },
    { label: 'Armies', href: 'armies.html' },
    { label: 'Rules', href: 'rules.html' },
    { label: 'Align photo', href: 'align.html', edit: true },
    { label: 'Changelog', href: 'changelog.html', admin: true },
    {
      label: 'Roadmap',
      href: 'https://claude.ai/artifact/L9uC2ca2c8U1i1Do4jumHh',
      title: 'Opens for the owner unless the doc is shared',
      admin: true,
    },
    { label: 'Game format', href: `${REPO}/blob/main/docs/game-format.md`, admin: true },
    { label: 'Code', href: REPO, admin: true },
  ];

  // The replay viewer belongs to Replays.
  const page = location.pathname.split('/').pop() || 'index.html';
  const here = page === 'replay.html' ? 'index.html' : page;

  document.querySelectorAll('nav.site-nav').forEach(nav => {
    const inner = document.createElement('div');
    inner.className = 'site-nav-inner';
    const brand = document.createElement('a');
    brand.className = 'brand';
    brand.href = 'index.html';
    brand.textContent = 'Battle Projector';
    const badge = document.createElement('span');
    badge.className = 'fan badge';
    badge.textContent = 'Unofficial fan tool';
    brand.append(badge);
    inner.append(brand);
    for (const l of LINKS) {
      const a = document.createElement('a');
      a.href = l.href;
      a.textContent = l.label;
      if (l.title) a.title = l.title;
      if (l.edit) a.classList.add('edit-only'); // an editing tool (js/edit-mode.js)
      if (l.admin) a.classList.add('admin-only'); // shown once an admin is logged in (js/site-account.js)
      if (/^https?:/.test(l.href)) {
        a.target = '_blank';
        a.rel = 'noopener';
        a.classList.add('ext');
      }
      if (l.href === here) a.setAttribute('aria-current', 'page');
      inner.append(a);
    }
    nav.append(inner);
  });
})();
