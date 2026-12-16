"use strict";
// Audio retries have their own event; never synthesize gameplay key presses.
(() => {
  let running = true;
  let lastWheelRetry = -Infinity;
  function notify() {
    if (running && !document.hidden) {
      window.dispatchEvent(new Event("midge-audio-input"));
    }
  }
  window.addEventListener("keydown", (event) => {
    if (!event.repeat && !event.altKey && !event.ctrlKey && !event.metaKey) notify();
  }, true);
  window.addEventListener("message", (event) => {
    if (event.source !== parent || event.origin !== location.origin) return;
    const input = event.data;
    if (input?.type === "midge-mini-state") {
      running = input.running === true;
      return;
    }
    if (input?.type !== "midge-wheel-input" ||
        !Number.isFinite(input.left) || !Number.isFinite(input.right) ||
        !(Math.abs(input.left) > 0 || Math.abs(input.right) > 0) ||
        !running || document.hidden) return;
    const now = performance.now();
    if (now - lastWheelRetry < 1000) return;
    lastWheelRetry = now;
    notify();
  });
})();
