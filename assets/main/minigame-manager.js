'use strict';
window.midgeMinigame = (() => {
  const overlay = document.getElementById('minigame-overlay');
  const frame = document.getElementById('minigame-frame');
  const localFile = location.protocol === 'file:';
  const messageOrigin = localFile ? '*' : location.origin;
  let point = null;
  let running = false;
  let finishing = false;

  function notify() {
    window.dispatchEvent(new Event('midge-minigame-state'));
  }

  function sendState() {
    if (!point) return;
    const play = running && !finishing && !document.hidden && !window.midgeAdmin?.paused;
    frame.contentWindow.postMessage({type:'midge-mini-state', running:play}, messageOrigin);
    if (play) frame.contentWindow.focus();
  }

  function unload() {
    point = null;
    running = false;
    finishing = false;
    overlay.hidden = true;
    frame.removeAttribute('src');
    notify();
  }

  function finish() {
    if (!point || finishing) return;
    finishing = true;
    sendState();
    const completed = point;
    window.midgeWorld.wipe(completed.color, () => {
      if (point !== completed) return;
      window.midgeWorld.complete(completed);
      window.midgeLife.reset({ highlightGain: true });
      unload();
      document.getElementById('viewport').focus({preventScroll:true});
    });
  }

  frame.addEventListener('load', () => {
    if (!point || finishing) return;
    running = true;
    sendState();
  });
  window.addEventListener('message', event => {
    if (event.source === frame.contentWindow &&
        (event.origin === location.origin || (localFile && event.origin === 'null')) &&
        event.data?.type === 'midge-scene-ended') finish();
  });
  window.addEventListener('midge-admin-state', sendState);
  document.addEventListener('visibilitychange', sendState);

  return {
    get active() { return point !== null; },
    open(trigger) {
      if (point) return;
      point = trigger;
      frame.title = trigger.entry.text;
      frame.src = trigger.destination;
      overlay.hidden = false;
      notify();
    },
    cancel: unload,
    finish,
  };
})();
