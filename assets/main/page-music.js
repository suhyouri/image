'use strict';
// Attach to the page's looping music. Retry blocked autoplay on real user input.
window.midgePageMusic = (() => {
  const music = document.getElementById('page-music');
  let wanted = false;
  let fadeFrame;
  function fadeTo(level, duration, done) {
    cancelAnimationFrame(fadeFrame);
    const initial = music.volume;
    level = Math.max(0, Math.min(1, level));
    if (!(duration > 0)) { music.volume = level; done?.(); return; }
    const start = performance.now();
    function tick(now) {
      const progress = Math.max(0, Math.min(1, (now - start) / duration));
      music.volume = Math.max(0, Math.min(1, initial + (level - initial) * progress));
      if (progress < 1) fadeFrame = requestAnimationFrame(tick);
      else done?.();
    }
    tick(start);
  }
  function fadeIn(duration = 1000) {
    music.volume = 0;
    setPlaying(true);
    fadeTo(1, duration);
  }
  function fadeOut(duration = 1000) {
    fadeTo(0, duration, () => setPlaying(false));
  }
  window.addEventListener('message', event => {
    if (parent !== window && event.source === parent && event.origin === location.origin &&
        event.data?.type === 'midge-page-fade-out') fadeOut();
  });
  function sync() {
    if (!wanted || document.hidden) music.pause();
    else if (music.paused) music.play().catch(() => {});
  }
  function setPlaying(value) {
    wanted = value;
    sync();
  }
  const inputs = ['pointerup', 'keydown'];
  for (const type of inputs) window.addEventListener(type, sync);
  // The embedded title passes pointer input through to the main game.
  if (parent !== window && location.protocol !== 'file:' && document.referrer &&
      new URL(document.referrer).origin === location.origin) {
    for (const type of inputs) parent.addEventListener(type, sync);
    window.addEventListener('pagehide', () => {
      for (const type of inputs) parent.removeEventListener(type, sync);
    }, { once: true });
  }
  document.addEventListener('visibilitychange', sync);
  window.addEventListener('pagehide', () => music.pause());
  window.addEventListener('pageshow', sync);
  if (music.autoplay) setPlaying(true);
  return { setPlaying, fadeIn, fadeOut };
})();
