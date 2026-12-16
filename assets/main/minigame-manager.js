'use strict';
window.midgeMinigame = (() => {
  const overlay = document.getElementById('minigame-overlay');
  const frame = document.getElementById('minigame-frame');
  // The dither wipe finishes on white. Keep it white until the game has painted.
  const loadingCover = document.createElement('div');
  loadingCover.id = 'minigame-loading-cover';
  loadingCover.setAttribute('aria-hidden', 'true');
  loadingCover.hidden = true;
  Object.assign(loadingCover.style, {
    position:'absolute', inset:'0', background:'#fff', zIndex:'1',
  });
  overlay.append(loadingCover);
  let revealFrame = null;
  function coverLoading() {
    cancelAnimationFrame(revealFrame); revealFrame = null;
    loadingCover.hidden = false;
  }
  function revealScene() {
    const current = token;
    cancelAnimationFrame(revealFrame);
    // Let the child run its first draw and let Chromium commit that frame.
    revealFrame = requestAnimationFrame(() => {
      revealFrame = requestAnimationFrame(() => {
        revealFrame = null;
        if (point && ready && !retrying && token === current) loadingCover.hidden = true;
      });
    });
  }
  const localFile = location.protocol === 'file:';
  const messageOrigin = localFile ? '*' : location.origin;
  const LOAD_MS = 30000, IDLE_MS = 120000, PULSE_MS = 20000;
  let point = null, running = false, finishing = false, ready = false;
  let token = '', attempts = 0, loadTimer = null, retryTimer = null;
  let lastActivity = 0, lastIdleArm = -Infinity, retrying = false;
  let idleTimer = null, pulseTimer = null;
  function notify() {
    document.body.classList.toggle('scene-active', point !== null);
    window.dispatchEvent(new Event('midge-minigame-state'));
  }
  function sendState() {
    if (!point) return;
    const play = running && !finishing && !retrying && !document.hidden && !window.midgeAdmin?.paused;
    frame.contentWindow.postMessage({type:'midge-mini-state', running:play}, messageOrigin);
    if (play) {
      frame.contentWindow.focus();
      activity(true);
      if (ready) armPulse();
    } else {
      clearTimeout(idleTimer); clearTimeout(pulseTimer);
      idleTimer = pulseTimer = null;
    }
  }
  function clearTimers() {
    cancelAnimationFrame(revealFrame); revealFrame = null;
    for (const timer of [loadTimer, retryTimer, idleTimer, pulseTimer]) clearTimeout(timer);
    loadTimer = retryTimer = idleTimer = pulseTimer = null;
  }
  function unload() {
    clearTimers();
    point = null; token = ''; running = finishing = ready = retrying = false;
    overlay.hidden = true;
    loadingCover.hidden = true;
    frame.removeAttribute('src');
    notify();
  }
  function goHome(reason) {
    console.warn('[This Midge recovery]', reason);
    window.midgeHome.goHome();
  }
  function fail(reason) {
    if (!point || finishing || retrying) return;
    clearTimers();
    console.warn('[This Midge scene failure]', point.destination, reason);
    if (attempts >= 1) { goHome('Scene failed twice: ' + reason); return; }
    attempts++;
    coverLoading();
    retrying = true; running = false; ready = false;
    sendState();
    token = ''; // Reject late messages from the previous attempt immediately.
    frame.removeAttribute('src');
    retryTimer = setTimeout(() => { if (point) navigate(); }, 1000);
  }
  function navigate() {
    clearTimers();
    coverLoading();
    token = crypto.randomUUID();
    ready = running = retrying = false;
    lastActivity = performance.now();
    frame.src = point.destination;
    loadTimer = setTimeout(() => fail('Scene preparation exceeded 30 seconds'), LOAD_MS);
  }
  function finish() {
    if (!point || finishing || retrying) return;
    finishing = true; clearTimers(); sendState();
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
    if (!point || finishing || retrying || !frame.hasAttribute('src')) return;
    running = true;
    frame.contentWindow.postMessage({type:'midge-scene-probe', token}, messageOrigin);
    sendState();
  });
  addEventListener('message', event => {
    if (!point || retrying || event.source !== frame.contentWindow ||
        !(event.origin === location.origin || (localFile && event.origin === 'null'))) return;
    const data = event.data;
    if (data?.type === 'midge-scene-ended') { finish(); return; }
    if (data?.token !== token) return;
    if (data.type === 'midge-scene-error') fail(data.reason);
    else if (data.type === 'midge-scene-ready') {
      ready = true; clearTimeout(loadTimer); loadTimer = null;
      activity(true); armPulse(); revealScene();
    } else if (data.type === 'midge-scene-alive') armPulse();
    else if (data.type === 'midge-scene-activity') activity();
  });
  function paused() { return document.hidden || !!window.midgeAdmin?.paused; }
  function armIdle(delay = IDLE_MS) {
    clearTimeout(idleTimer);
    idleTimer = setTimeout(() => {
      idleTimer = null;
      if (!point || finishing || retrying || paused()) return;
      const remaining = IDLE_MS - (performance.now() - lastActivity);
      if (remaining > 0) armIdle(remaining);
      else goHome('No scene input for two minutes');
    }, delay);
    lastIdleArm = performance.now();
  }
  function activity(force = false) {
    if (!point || finishing || retrying || paused()) return;
    lastActivity = performance.now();
    // Continuous wheel packets update the timestamp; rearm at most once a second.
    if (force || idleTimer === null || lastActivity - lastIdleArm >= 1000) armIdle();
  }
  function armPulse() {
    clearTimeout(pulseTimer); pulseTimer = null;
    if (!point || !ready || finishing || retrying || paused()) return;
    pulseTimer = setTimeout(() => {
      pulseTimer = null;
      if (point && ready && !finishing && !retrying && !paused())
        fail('Scene frame updates stopped');
    }, PULSE_MS);
  }
  addEventListener('midge-admin-state', sendState);
  document.addEventListener('visibilitychange', sendState);
  return {
    get active() { return point !== null; },
    get diagnostics() { return {ready, attempts, retrying, running, finishing}; },
    open(trigger) {
      if (point) return;
      point = trigger; attempts = 0; finishing = false;
      frame.title = trigger.entry.text;
      overlay.hidden = false;
      navigate(); notify();
    },
    activity, cancel: unload, finish,
  };
})();
