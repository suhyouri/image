'use strict';
window.mayflyScene = (() => {
  let ending = false;

  function complete(delay = 0) {
    if (window.parent === window || ending) return;
    ending = true;
    const origin = location.protocol === 'file:' ? '*' : location.origin;
    setTimeout(() => window.parent.postMessage({type:'mayfly-scene-ended'}, origin), delay);
  }

  return { complete };
})();
