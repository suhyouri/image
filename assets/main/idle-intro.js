'use strict';

(() => {
  const heldKeys = new Set();
  const arrows = new Set(['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown']);
  let lastActivity = performance.now();
  let wasPaused = paused();

  function paused() {
    return document.hidden || window.midgeHome.waiting || window.midgeWorld.paused || !!window.midgeLife?.respawnVisible;
  }

  function restartCountdown() {
    lastActivity = performance.now();
    wasPaused = paused();
  }

  window.addEventListener('keydown', event => {
    if (arrows.has(event.key) && !event.metaKey && !event.ctrlKey && !event.altKey)
      heldKeys.add(event.key);
    restartCountdown();
  });
  window.addEventListener('keyup', event => {
    heldKeys.delete(event.key);
    restartCountdown();
  });
  for (const type of ['pointerdown', 'pointerup', 'pointermove', 'wheel'])
    window.addEventListener(type, restartCountdown, {capture: true, passive: true});
  for (const type of ['midge-home-state', 'midge-dialogue', 'midge-minigame-state', 'midge-admin-state', 'midge-death', 'midge-respawn'])
    window.addEventListener(type, () => {
      heldKeys.clear();
      restartCountdown();
    });
  window.addEventListener('blur', () => {
    heldKeys.clear();
    restartCountdown();
  });
  document.addEventListener('visibilitychange', () => {
    heldKeys.clear();
    restartCountdown();
  });

  function update(now) {
    const seconds = Number(document.body.dataset.idleIntroSeconds ?? 5);
    const enabled = document.body.dataset.showIntroOnLoad === 'on' && Number.isFinite(seconds) && seconds > 0;
    if (!enabled || paused()) {
      lastActivity = now;
      wasPaused = true;
    } else {
      // Serial packets continue while a wheel is stationary. Count actual motion only.
      const wheels = window.midgeController?.sample() ?? {left: 0, right: 0};
      if (wasPaused || heldKeys.size || Math.abs(wheels.left) > 0 || Math.abs(wheels.right) > 0)
        lastActivity = now;
      wasPaused = false;
      if (now - lastActivity >= seconds * 1000) {
        lastActivity = now;
        window.midgeHome.goHome();
      }
    }
    requestAnimationFrame(update);
  }
  requestAnimationFrame(update);
})();
