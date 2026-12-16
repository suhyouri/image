'use strict';
// Called from the successful end of the production render loop, not a separate timer.
window.midgeHealth = (() => {
  let lastSent = -Infinity, pending = false;
  function frame(now) {
    if (pending || now - lastSent < 5000 || location.protocol === 'file:') return;
    lastSent = now; pending = true;
    fetch('/__kiosk/heartbeat', {
      method: 'POST', headers: {'Content-Type':'application/json'},
      body: JSON.stringify({page:'index', rendered:true}),
      signal: AbortSignal.timeout(3000), cache:'no-store',
    }).catch(() => {}).finally(() => { pending = false; });
  }
  return {frame};
})();
