/**
 * Playback controls and tab switching.
 */
$('#play').onclick = () => {
  if (playing) {
    playing = false;
    p = 1;
    render();
    return;
  }
  if (fi >= G.frames.length - 1 && p >= 1) fi = 0;
  if (p >= 1) p = 0;
  playing = true;
  if (view === 'edit') setView('watch');
};
$('#prev').onclick = () => go(fi - 1, playing);
$('#next').onclick = () => go(fi + 1, playing);
$('#scrub').oninput = e => go(+e.target.value, false);
$('#speed').onchange = e => (speed = +e.target.value);
$('#ticks').onclick = e => {
  const b = e.target.closest('button');
  if (b) go(+b.dataset.f, playing);
};
$('#feed').onclick = e => {
  const h = e.target.closest('h4');
  if (h) go(+h.dataset.f, false);
};
$('#armies').onclick = e => {
  const li = e.target.closest('li');
  if (li) {
    sel = sel === li.dataset.id ? null : li.dataset.id;
    feedKey = '';
    render();
    if (view === 'edit') drawEditor();
  }
};
document.querySelectorAll('nav.views button').forEach(b => (b.onclick = () => setView(b.dataset.v)));
/** Switch tab: watch, report, edit (builder) or data (import / export). */
function setView(v) {
  view = v;
  if (v === 'data') {
    listPanel.render();
    serverPanel.render();
  }
  document
    .querySelectorAll('nav.views button')
    .forEach(b => b.setAttribute('aria-pressed', b.dataset.v === v));
  $('#main').classList.toggle('hide', v === 'report' || v === 'data');
  $('#report').classList.toggle('hide', v !== 'report');
  $('#data').classList.toggle('hide', v !== 'data');
  $('#feedp').classList.toggle('hide', v === 'edit');
  $('#editp').classList.toggle('hide', v !== 'edit');
  if (v === 'edit') {
    playing = false;
    p = 1;
    drawEditor();
  }
  if (v === 'report') drawReport();
  if (v === 'data') drawData();
  feedKey = '';
  render();
}

// Leaving editor mode (js/edit-mode.js) closes the Builder and Import / export.
window.addEventListener('edit-mode', e => {
  if (!e.detail.on && (view === 'edit' || view === 'data')) setView('watch');
});
