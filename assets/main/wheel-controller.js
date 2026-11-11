'use strict';
window.mayflyController = (() => {
  const motion = new window.MayflyWheelMotion();
  const panel = document.createElement('details');
  panel.id = 'wheel-controller';
  panel.hidden = true;
  panel.innerHTML = `
    <summary>휠 연결</summary>
    <div class="wheel-settings">
      <button type="button" id="wheel-connect">Arduino 연결</button>
      <button type="button" id="wheel-close">닫기</button>
      <p id="wheel-status" role="status">USB로 연결한 Arduino를 선택하세요.</p>
      <p id="wheel-angles">왼쪽 —° · 오른쪽 —°</p>
      <label><input id="wheel-left-reverse" type="checkbox"> 왼쪽 방향 반전</label>
      <label><input id="wheel-right-reverse" type="checkbox"> 오른쪽 방향 반전</label>
      <label>감도 <select id="wheel-sensitivity">
        <option value="360">낮게</option><option value="180" selected>보통</option><option value="90">높게</option>
      </select></label>
      <p class="wheel-help">양쪽을 바깥으로 돌렸을 때 전진하도록 방향을 맞추세요. 시리얼 모니터는 닫아 주세요.</p>
      <p class="wheel-help">Ctrl+Shift+S 또는 오른쪽 아래 3초 길게 누르기로 이 창을 여닫습니다.</p>
    </div>`;
  document.getElementById('screen').append(panel);
  const trigger = document.createElement('div');
  trigger.id = 'wheel-admin-trigger';
  trigger.setAttribute('aria-hidden', 'true');
  document.getElementById('screen').append(trigger);
  function showPanel(visible) {
    panel.hidden = !visible;
    panel.open = visible;
    trigger.hidden = visible;
    if (visible) panel.querySelector('#wheel-connect').focus();
    else if (panel.contains(document.activeElement)) document.getElementById('viewport').focus({ preventScroll: true });
  }
  panel.querySelector('#wheel-close').addEventListener('click', () => showPanel(false));
  panel.addEventListener('toggle', () => { if (!panel.open) showPanel(false); });
  window.addEventListener('keydown', event => {
    if (event.ctrlKey && event.shiftKey && event.code === 'KeyS' && !event.altKey && !event.metaKey) {
      event.preventDefault();
      if (!event.repeat) showPanel(panel.hidden);
    } else if (event.key === 'Escape' && !panel.hidden) showPanel(false);
  });
  window.addEventListener('message', event => {
    if (event.source === document.getElementById('minigame-frame').contentWindow &&
        event.origin === window.location.origin && event.data?.type === 'mayfly-wheel-admin-toggle') {
      showPanel(panel.hidden);
    }
  });
  let holdTimer = null, holdPointer = null, holdX = 0, holdY = 0;
  function cancelHold() {
    clearTimeout(holdTimer);
    holdTimer = null; holdPointer = null;
  }
  trigger.addEventListener('pointerdown', event => {
    if (!event.isPrimary || event.button !== 0) return;
    event.preventDefault();
    cancelHold();
    holdPointer = event.pointerId; holdX = event.clientX; holdY = event.clientY;
    trigger.setPointerCapture(event.pointerId);
    holdTimer = setTimeout(() => { cancelHold(); showPanel(true); }, 3000);
  });
  trigger.addEventListener('pointermove', event => {
    if (event.pointerId === holdPointer && Math.hypot(event.clientX - holdX, event.clientY - holdY) > 12) cancelHold();
  });
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) trigger.addEventListener(type, cancelHold);
  window.addEventListener('blur', cancelHold);
  document.addEventListener('visibilitychange', cancelHold);
  const button = panel.querySelector('#wheel-connect');
  const status = panel.querySelector('#wheel-status');
  const angleDisplay = panel.querySelector('#wheel-angles');
  const leftReverse = panel.querySelector('#wheel-left-reverse');
  const rightReverse = panel.querySelector('#wheel-right-reverse');
  const sensitivity = panel.querySelector('#wheel-sensitivity');
  let port = null, reader = null, readTask = null, busy = false, stopping = false;
  let lastUi = -Infinity, hasData = false;
  const supported = window.isSecureContext && 'serial' in navigator;
  let autoEnabled = true, autoTimer = null, preferredPort = null, preferredInfo = null;
  try { preferredInfo = JSON.parse(localStorage.getItem('mayfly-wheel-port') || 'null'); } catch { /* Optional preference. */ }
  function scheduleAutoConnect(delay = 2000) {
    if (!supported || !autoEnabled || autoTimer !== null) return;
    autoTimer = setTimeout(() => { autoTimer = null; autoConnect(); }, delay);
  }
  async function autoConnect() {
    if (!supported || !autoEnabled || port) return;
    if (busy) { scheduleAutoConnect(); return; }
    busy = true; button.disabled = true;
    try {
      const ports = await navigator.serial.getPorts();
      if (!autoEnabled) return;
      let selectedPort = ports.includes(preferredPort) ? preferredPort : null;
      if (!selectedPort && preferredInfo) {
        const matches = ports.filter(candidate => {
          const info = candidate.getInfo();
          return info.usbVendorId === preferredInfo.usbVendorId && info.usbProductId === preferredInfo.usbProductId;
        });
        if (matches.length === 1) selectedPort = matches[0];
      } else if (!selectedPort && ports.length === 1) selectedPort = ports[0];
      if (selectedPort) await openPort(selectedPort);
      else status.textContent = '관리자 연결이 필요합니다. Arduino 연결을 눌러 주세요.';
    } catch (error) {
      logError('automatic connect', error);
      diagnostics.state = port ? diagnostics.state : 'disconnected';
      status.textContent = '자동 연결에 실패했습니다. USB와 다른 시리얼 프로그램을 확인하세요.';
    } finally {
      busy = false; button.disabled = false;
      if (!port) scheduleAutoConnect();
    }
  }
  async function openPort(selectedPort) {
    diagnostics.state = 'opening';
    console.info('[This Midge Serial] Opening port', selectedPort.getInfo(), { baudRate: 115200 });
    await selectedPort.open({ baudRate: 115200, dataBits: 8, stopBits: 1, parity: 'none', flowControl: 'none' });
    port = preferredPort = selectedPort;
    const info = selectedPort.getInfo();
    if (Number.isInteger(info.usbVendorId) && Number.isInteger(info.usbProductId)) {
      preferredInfo = { usbVendorId: info.usbVendorId, usbProductId: info.usbProductId };
      try { localStorage.setItem('mayfly-wheel-port', JSON.stringify(preferredInfo)); } catch { /* Optional preference. */ }
    }
    stopping = false; hasData = false; motion.reset();
    Object.assign(diagnostics, {
      state: 'open', chunks: 0, bytes: 0, lines: 0, accepted: 0, rejected: 0,
      lastChunk: '', lastLine: '', lastError: null,
    });
    lastReceiveLog = lastRejectLog = -Infinity;
    console.info('[This Midge Serial] Port opened', { readable: !!selectedPort.readable });
    button.textContent = '연결 해제';
    status.textContent = '연결됨 · Arduino의 첫 데이터를 기다립니다.';
    panel.querySelector('summary').textContent = '휠 연결됨';
    showPanel(false);
    readTask = read(selectedPort);
  }
  const diagnostics = {
    state: 'disconnected', chunks: 0, bytes: 0, lines: 0, accepted: 0, rejected: 0,
    lastChunk: '', lastLine: '', lastError: null,
  };
  let lastReceiveLog = -Infinity, lastRejectLog = -Infinity;
  function logError(stage, error) {
    diagnostics.lastError = { stage, name: error.name, message: error.message };
    console.error(`[This Midge Serial] ${stage}`, error);
  }
  try {
    const saved = JSON.parse(localStorage.getItem('mayfly-wheel-settings') || 'null');
    if (saved) {
      leftReverse.checked = saved.leftReverse === true;
      rightReverse.checked = saved.rightReverse === true;
      if (['90', '180', '360'].includes(saved.sensitivity)) sensitivity.value = saved.sensitivity;
    }
  } catch { /* Storage may be disabled. */ }
  function applySettings() {
    motion.leftSign = leftReverse.checked ? -1 : 1;
    motion.rightSign = rightReverse.checked ? -1 : 1;
    motion.fullSpeed = Number(sensitivity.value);
    motion.reset();
  }
  applySettings();
  [leftReverse, rightReverse, sensitivity].forEach(control => control.addEventListener('change', () => {
    applySettings();
    try {
      localStorage.setItem('mayfly-wheel-settings', JSON.stringify({
        leftReverse: leftReverse.checked, rightReverse: rightReverse.checked, sensitivity: sensitivity.value,
      }));
    } catch { /* Input still works without persisted settings. */ }
  }));
  function blocked() { return document.hidden || !!window.mayflyAdmin?.paused; }
  function sample() { return blocked() ? { left: 0, right: 0 } : motion.sample(performance.now()); }
  async function read(selectedPort) {
    let ending = '연결이 해제되었습니다.';
    try {
      // Recoverable serial errors replace readable with a new stream.
      while (!stopping && selectedPort.readable) {
        const decoder = new TextDecoder();
        let pending = '', discarding = false;
        reader = selectedPort.readable.getReader();
        try {
          while (!stopping) {
            const { value, done } = await reader.read();
            if (done) return;
            if (!value) continue;
            const chunk = decoder.decode(value, { stream: true });
            diagnostics.chunks++;
            diagnostics.bytes += value.byteLength;
            diagnostics.lastChunk = chunk.slice(-192);
            pending += chunk;
            let newline;
            while ((newline = pending.indexOf('\n')) !== -1) {
              const line = pending.slice(0, newline).trim();
              pending = pending.slice(newline + 1);
              if (discarding) { discarding = false; continue; }
              const now = performance.now();
              diagnostics.lines++;
              diagnostics.lastLine = line.slice(0, 192);
              if (line.length <= 96 && motion.receive(line, now)) {
                diagnostics.accepted++;
                hasData = true;
                if (now - lastReceiveLog >= 1000) {
                  console.info('[This Midge Serial] received', {
                    line, angles: [...motion.lastAngles], input: sample(),
                    blocked: blocked(), accepted: diagnostics.accepted,
                  });
                  lastReceiveLog = now;
                }
                if (blocked()) motion.reset();
              } else {
                diagnostics.rejected++;
                if (now - lastRejectLog >= 1000) {
                  console.warn('[This Midge Serial] Invalid CSV (expected angle1,angle2)', diagnostics.lastLine);
                  lastRejectLog = now;
                }
              }
            }
            // Drop an overlong frame through its next newline, not just its prefix.
            if (pending.length > 96) {
              console.warn('[This Midge Serial] Frame exceeds 96 characters; waiting for newline', diagnostics.lastChunk);
              pending = ''; discarding = true;
            }
          }
        } catch (error) {
          if (!stopping) {
            logError('read', error);
            motion.reset();
            if (!selectedPort.readable) throw error;
            console.info('[This Midge Serial] Resuming with a new readable stream');
          }
        } finally {
          reader.releaseLock();
          reader = null;
        }
      }
    } catch (error) {
      if (!stopping) {
        logError('receive stopped', error);
        ending = '수신이 중단되었습니다. USB와 연결 속도를 확인하고 다시 연결하세요.';
      }
    } finally {
      try {
        await selectedPort.close();
        port = null;
        diagnostics.state = 'disconnected';
        console.info('[This Midge Serial] Port closed');
      } catch (error) {
        logError('close', error);
        diagnostics.state = 'close-error';
        ending = '포트를 닫지 못했습니다. 연결 해제를 다시 눌러 주세요.';
      }
      motion.reset();
      hasData = false;
      button.textContent = port ? '연결 해제' : 'Arduino 연결';
      panel.querySelector('summary').textContent = '휠 연결';
      angleDisplay.textContent = '왼쪽 —° · 오른쪽 —°';
      status.textContent = ending;
      if (!stopping && !port) scheduleAutoConnect();
    }
  }
  button.addEventListener('click', async () => {
    if (busy) return;
    busy = true; button.disabled = true;
    try {
      if (port) {
        autoEnabled = false;
        clearTimeout(autoTimer); autoTimer = null;
        stopping = true;
        if (reader) {
          try { await reader.cancel(); } finally { await readTask; }
        } else {
          await readTask;
          // A previous close failure leaves the port available for another try.
          if (port) {
            await port.close();
            port = null;
            diagnostics.state = 'disconnected';
            button.textContent = 'Arduino 연결';
            status.textContent = '연결이 해제되었습니다.';
            console.info('[This Midge Serial] Port closed');
          }
        }
      } else {
        const selectedPort = await navigator.serial.requestPort();
        autoEnabled = true;
        await openPort(selectedPort);
      }
    } catch (error) {
      logError('connect/disconnect', error);
      diagnostics.state = port ? 'close-error' : 'disconnected';
      status.textContent = error.name === 'NotFoundError'
        ? '기기를 선택하지 않았습니다. 다시 연결할 수 있습니다.'
        : '연결할 수 없습니다. 시리얼 모니터·다른 게임 창을 닫고 USB 연결을 확인하세요.';
    } finally { busy = false; button.disabled = false; }
  });
  if (!supported) {
    button.disabled = true;
    status.textContent = 'Chrome 또는 Edge에서 localhost 주소로 실행해 주세요.';
  }
  if (supported) {
    navigator.serial.addEventListener('connect', () => scheduleAutoConnect(750));
    scheduleAutoConnect(0);
  }
  for (const type of ['mayfly-home-state', 'mayfly-dialogue', 'mayfly-minigame-state', 'mayfly-admin-state']) {
    window.addEventListener(type, () => motion.reset());
  }
  document.addEventListener('visibilitychange', () => motion.reset());
  function tick(now) {
    const wheels = sample();
    if (window.mayflyHome?.waiting && (wheels.left || wheels.right)) window.mayflyHome.start();
    if (window.mayflyMinigame?.active) {
      document.getElementById('minigame-frame').contentWindow.postMessage({ type: 'mayfly-wheel-input', ...wheels }, '*');
    }
    if (diagnostics.state === 'open' && now - lastUi >= 200) {
      lastUi = now;
      if (motion.lastAngles) angleDisplay.textContent = `왼쪽 ${motion.lastAngles[0].toFixed(1)}° · 오른쪽 ${motion.lastAngles[1].toFixed(1)}°`;
      status.textContent = now - motion.lastReceived <= 1000
        ? '연결됨 · 휠을 돌려 조작하세요.'
        : hasData ? '데이터 수신이 멈췄습니다. USB 연결을 확인하세요.' : '연결됨 · 115200 baud 데이터를 기다립니다.';
    }
    requestAnimationFrame(tick);
  }
  requestAnimationFrame(tick);
  return {
    sample,
    get connected() { return port !== null; },
    get diagnostics() {
      return {
        ...diagnostics, autoEnabled, panelVisible: !panel.hidden, readable: !!port?.readable, reading: reader !== null,
        lastAngles: motion.lastAngles ? [...motion.lastAngles] : null,
        lastReceived: motion.lastReceived, input: sample(), blocked: blocked(),
      };
    },
  };
})();
