'use strict';
// Scene failures are events. Observe only the existing loader/status elements.
(() => {
  if (parent === window) return;
  const origin = location.protocol === 'file:' ? '*' : location.origin;
  const explicit = /scene_\d+\.html$/.test(location.pathname);
  let token = null, loaded = false, ready = false, failed = null, disposed = false;
  let explicitReady = false, lastActivity = -Infinity, pulseTimer = null, pulseFrame = null;
  let errorElement, statusElement, loadingElement;
  const observer = new MutationObserver(inspectLoader);
  function send(type, extra = {}) {
    if (token && !disposed) parent.postMessage({type, token, ...extra}, origin);
  }
  function stopPulse() {
    clearTimeout(pulseTimer); cancelAnimationFrame(pulseFrame);
    pulseTimer = pulseFrame = null;
  }
  function pulse() {
    if (!ready || failed || disposed) return;
    // One frame callback per five seconds verifies that rendering is responsive.
    pulseFrame = requestAnimationFrame(() => {
      pulseFrame = null;
      if (!ready || failed || disposed) return;
      send('midge-scene-alive');
      pulseTimer = setTimeout(pulse, 5000);
    });
  }
  function fail(reason) {
    if (failed || disposed) return;
    failed = String(reason || 'Scene failed').slice(0, 300);
    stopPulse(); observer.disconnect();
    send('midge-scene-error', {reason:failed});
  }
  function inspectLoader() {
    if (disposed || failed) return;
    const visibleError = errorElement && !errorElement.hidden && errorElement.getClientRects().length;
    const statusError = statusElement && statusElement.classList.contains('error') && !statusElement.hidden;
    const text = [statusElement, loadingElement].map(el => (el?.textContent || '') + ' ' + (el?.getAttribute('aria-label') || '')).join(' ');
    if (visibleError || statusError || /장면을 불러올 수 없|장면 이미지를.*(?:없|실패)|에셋을 불러오지 못|이미지를 불러올 수 없/.test(text)) {
      fail(errorElement?.textContent || text); return;
    }
    if (!loaded || ready) return;
    const stillLoading = loadingElement && !loadingElement.hidden && loadingElement.getClientRects().length;
    if (!stillLoading && (!explicit || explicitReady)) {
      ready = true;
      send('midge-scene-ready');
      pulseTimer = setTimeout(pulse, 5000);
    }
  }
  window.midgeSceneHealth = {ready() { explicitReady = true; inspectLoader(); }, fail};
  addEventListener('error', event => {
    const target = event.target;
    if (target === window) fail(event.message);
    else if (target instanceof HTMLScriptElement || target instanceof HTMLImageElement)
      fail('Required scene resource failed: ' + (target.src || 'unknown'));
  }, true);
  addEventListener('unhandledrejection', event => fail(event.reason?.message || event.reason));
  addEventListener('DOMContentLoaded', () => {
    errorElement = document.getElementById('error');
    statusElement = document.getElementById('status');
    loadingElement = document.getElementById('loading');
    for (const el of [errorElement, statusElement, loadingElement]) {
      if (el) observer.observe(el, {attributes:true, attributeFilter:['hidden','class','aria-label'], childList:true, characterData:true, subtree:true});
    }
    inspectLoader();
  }, {once:true});
  addEventListener('load', () => { loaded = true; inspectLoader(); }, {once:true});
  addEventListener('message', event => {
    if (event.source !== parent || (origin !== '*' && event.origin !== origin) ||
        event.data?.type !== 'midge-scene-probe' || typeof event.data.token !== 'string') return;
    token = event.data.token;
    if (failed) send('midge-scene-error', {reason:failed});
    else if (ready) send('midge-scene-ready');
  });
  function activity(event) {
    const now = performance.now();
    if (!event.isTrusted || now - lastActivity < 500) return;
    lastActivity = now; send('midge-scene-activity');
  }
  for (const name of ['keydown','pointerdown','pointermove','wheel'])
    addEventListener(name, activity, {capture:true,passive:true});
  addEventListener('pagehide', () => { disposed = true; stopPulse(); observer.disconnect(); }, {once:true});
})();
