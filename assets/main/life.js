'use strict';
window.midgeLife = (() => {
  const initialSeconds=()=>window.midgeSettings?.lifeSeconds??60;
  const timeAttackEnabled=()=>document.body.dataset.timeAttack!=='off';
  const TRIGGER_BONUS = 10;
  const GAIN_HOLD_MS = 900, GAIN_FADE_MS = 700;
  const GAIN_COLOR = [255, 223, 77];
  const GREEN_GAIN_COLOR = [0, 255, 42];
  const hud = document.getElementById('life-hud');
  const meter = document.getElementById('life-meter');
  const meterContext = meter.getContext('2d');
  const dither = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
  const effects = document.getElementById('life-effects');
  let remaining = initialSeconds(), elapsed = 0;
  let gainBands = [], gainFrame = null;
  let gainMessage = null, gainMessageTimer = null;
  let respawnMessage = null, respawnTimer = null, cancelRespawnTyping;
  function clearRespawnMessage() {
    cancelRespawnTyping?.();
    cancelRespawnTyping = undefined;
    if (respawnTimer !== null) clearTimeout(respawnTimer);
    respawnMessage?.remove();
    respawnMessage = respawnTimer = null;
  }
  function clearGainMessage() {
    if (gainMessageTimer !== null) clearTimeout(gainMessageTimer);
    gainMessage?.remove();
    gainMessage = gainMessageTimer = null;
  }
  function showGainMessage(color) {
    clearGainMessage();
    gainMessage = document.createElement('canvas');
    gainMessage.className = 'life-gain-message';
    window.midgeBitmapText.draw(gainMessage, `+${TRIGGER_BONUS}`);
    if (color) {
      const ctx = gainMessage.getContext('2d');
      ctx.globalCompositeOperation = 'source-in';
      ctx.fillStyle = 'rgb(' + color.join(',') + ')';
      ctx.fillRect(0, 0, gainMessage.width, gainMessage.height);
    }
    effects.append(gainMessage);
    gainMessageTimer = setTimeout(clearGainMessage, GAIN_HOLD_MS + GAIN_FADE_MS);
  }
  function clearGainFeedback() {
    clearGainMessage();
    gainBands = [];
    if (gainFrame !== null) cancelAnimationFrame(gainFrame);
    gainFrame = null;
  }
  function animateGain(now) {
    gainFrame = null;
    render(now);
    if (gainBands.length) gainFrame = requestAnimationFrame(animateGain);
  }
  function showGain(before, after, color = GAIN_COLOR) {
    if (after <= before) return;
    gainBands.push({ from: Math.max(0, before), to: after, color, started: performance.now() });
    if (gainFrame === null) gainFrame = requestAnimationFrame(animateGain);
  }
  function render(now = performance.now()) {
    gainBands = gainBands.filter(band => now - band.started < GAIN_HOLD_MS + GAIN_FADE_MS);
    // Include overflow in the scale so a +10 award is visible even on a full bar.
    const scale = Math.max(initialSeconds(), remaining);
    const text = `남은시간: ${remaining}초`;
    hud.setAttribute('aria-label', text);
    const filled = Math.min(meter.height, Math.ceil(meter.height * remaining / scale));
    meterContext.fillStyle = '#141414';
    meterContext.fillRect(0, 0, meter.width, meter.height);
    for (let y = 0; y < meter.height; y++) {
      const isFilled = y >= meter.height - filled;
      let color = isFilled ? '#fff' : '#444';
      if (isFilled) {
        const secondsAtRow = (meter.height - y - 0.5) * scale / meter.height;
        const band = gainBands.find(band => secondsAtRow >= band.from && secondsAtRow < band.to);
        if (band) {
          const fade = Math.max(0, Math.min(1, (now - band.started - GAIN_HOLD_MS) / GAIN_FADE_MS));
          const rgb = band.color.map(channel => Math.round(channel + (255 - channel) * fade));
          color = `rgb(${rgb.join(',')})`;
        }
      }
      meterContext.fillStyle = color;
      for (let x = 0; x < meter.width; x++) {
        const threshold = dither[(y % 4) * 4 + x % 4];
        if (threshold >= (isFilled ? 12 : 3)) continue;
        meterContext.fillRect(x, y, 1, 1);
      }
    }
  }
  function showRespawn(text) {
    if (!timeAttackEnabled() && typeof text !== 'string') return;
    clearRespawnMessage();
    const message=document.createElement('canvas');
    respawnMessage = message;
    message.className='respawn-message';
    const copy = typeof text === 'string' ? text : '다시 처음으로 돌아왔다.';
    message.setAttribute('aria-label', copy);
    message.setAttribute('role', 'status');
    cancelRespawnTyping = window.midgeBitmapText.type([[message,copy]]);
    effects.append(message);
    respawnTimer = setTimeout(clearRespawnMessage,5000);
  }
  function reset({ highlightGain = false } = {}) {
    const before = remaining;
    clearGainFeedback();
    clearRespawnMessage();
    remaining = initialSeconds(); elapsed = 0;
    effects.replaceChildren();
    if (highlightGain && timeAttackEnabled()) showGain(before, remaining);
    render();
  }
  function awardTime(color) {
    if (!timeAttackEnabled()) return;
    const before = remaining;
    remaining += TRIGGER_BONUS;
    showGain(before, remaining, color);
    showGainMessage(color);
    render();
  }
  window.addEventListener('midge-story-read', event => {
    awardTime(event.detail?.isQuote === false ? GREEN_GAIN_COLOR : GAIN_COLOR);
  });
  render();
  return {
    get remaining() { return remaining; },
    get respawnVisible() { return respawnMessage !== null; },
    reset,
    setRemaining(value) {
      if(!Number.isInteger(value)||value<0||value>86400)throw Error('0~86400 사이의 정수 초를 입력해 주세요.');
      clearGainFeedback();remaining=value;elapsed=0;render();
    },
    showRespawn,
    position(x, y) {
      effects.style.transform = `translate3d(${x + 40}px, ${y - 24}px, 0)`;
    },
    update(dt) {
      if (!timeAttackEnabled()) {
        elapsed = 0;
        if (gainBands.length || gainMessage) clearGainFeedback();
        return false;
      }
      if (!Number.isFinite(dt) || dt <= 0) return remaining === 0;
      elapsed += dt;
      const seconds = Math.floor(elapsed + 1e-9);
      if (seconds > 0) {
        elapsed = Math.max(0, elapsed - seconds);
        const spent = Math.min(remaining, seconds);
        remaining = Math.max(0, remaining - seconds);
        // The highlighted increase follows the same countdown as the white fill.
        gainBands.forEach(band => { band.from -= spent; band.to -= spent; });
        render();
      }
      return remaining === 0;
    },
  };
})();
