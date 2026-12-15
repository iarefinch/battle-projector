/**
 * Rule tips: tap or click any element with data-tip-title (rule and ability tags on datasheets) to
 * see what it does, and where a gained one came from, in a small box next to it. Hovering shows the
 * same through the title attribute. Tap elsewhere, press Escape or tap the tag again to close.
 * One box for the whole page; works on any page that loads this file.
 */
(function () {
  'use strict';

  let box = null,
    owner = null;

  function close() {
    if (box) box.remove();
    box = owner = null;
  }

  function open(el) {
    close();
    owner = el;
    const esc = s => String(s || '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
    box = document.createElement('div');
    box.className = 'rule-tip';
    box.setAttribute('role', 'dialog');
    box.innerHTML = `<b>${esc(el.dataset.tipTitle)}</b>${el.dataset.tipText ? `<p>${esc(el.dataset.tipText)}</p>` : ''}${
      el.dataset.tipFrom ? `<p class="from">✦ Gained from ${esc(el.dataset.tipFrom)}</p>` : ''
    }`;
    document.body.append(box);
    const r = el.getBoundingClientRect(),
      w = Math.min(320, innerWidth - 16);
    box.style.width = `${w}px`;
    box.style.left = `${Math.max(8, Math.min(innerWidth - w - 8, r.left + scrollX))}px`;
    const below = r.bottom + scrollY + 6;
    box.style.top = `${below}px`;
    // Not enough room below: show it above the tag.
    if (r.bottom + box.offsetHeight + 12 > innerHeight && r.top > box.offsetHeight + 12)
      box.style.top = `${r.top + scrollY - box.offsetHeight - 6}px`;
  }

  document.addEventListener('click', e => {
    const el = e.target.closest('[data-tip-title]');
    if (el) {
      e.preventDefault();
      e.stopPropagation(); // don't fold a <details> the tag sits in
      if (el === owner) close();
      else open(el);
    } else if (!e.target.closest('.rule-tip')) close();
  });
  document.addEventListener('keydown', e => e.key === 'Escape' && close());
  addEventListener('resize', close);
})();
