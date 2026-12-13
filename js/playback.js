/**
 * Playback clock: frame timing, the animation loop and jumping between frames.
 */
function dur(i) {
  return Math.max(3.5, 1.3 * G.frames[i].events.length, 3.4 * lines(i).length);
}
/**
 * Animation loop: advance progress through the current frame by elapsed time, move to the next
 * frame when it ends (while playing) and redraw. Runs every animation frame.
 */
function tick(t) {
  if (playing) {
    const dt = Math.min(0.1, (t - last) / 1000);
    p += (dt * speed) / dur(fi);
    if (p >= 1) {
      if (fi < G.frames.length - 1) {
        fi++;
        p = 0;
      } else {
        p = 1;
        playing = false;
      }
    }
    render();
  }
  if (view3d && T) {
    try {
      if (!playing) update3d();
      frame3d(t);
    } catch (e) {
      fail3d(e);
    }
  }
  last = t;
  requestAnimationFrame(tick);
}
/** Jump to frame i (clamped), restarting its animation; `play` starts or keeps playback. */
function go(i, play) {
  fi = Math.max(0, Math.min(G.frames.length - 1, i));
  p = play ? 0 : 1;
  playing = !!play && view !== 'edit';
  render();
  if (view === 'edit') drawEditor();
}
