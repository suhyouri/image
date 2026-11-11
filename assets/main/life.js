'use strict';
window.mayflyLife = (() => {
  const initialSeconds=()=>window.mayflySettings?.lifeSeconds??60;
  const TRIGGER_BONUS = 5;
  const hud = document.getElementById('life-hud');
  const meter = document.getElementById('life-meter');
  const meterContext = meter.getContext('2d');
  const dither = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
  const effects = document.getElementById('life-effects');
  let remaining = initialSeconds(), elapsed = 0;
  function render() {
    const text = `남은시간: ${remaining}초`;
    hud.setAttribute('aria-label', text);
    const filled = Math.min(meter.height, Math.ceil(meter.height * remaining / initialSeconds()));
    meterContext.fillStyle = '#141414';
    meterContext.fillRect(0, 0, meter.width, meter.height);
    for (let y = 0; y < meter.height; y++) {
      const isFilled = y >= meter.height - filled;
      meterContext.fillStyle = isFilled ? '#fff' : '#444';
      for (let x = 0; x < meter.width; x++) {
        const threshold = dither[(y % 4) * 4 + x % 4];
        if (threshold >= (isFilled ? 12 : 3)) continue;
        meterContext.fillRect(x, y, 1, 1);
      }
    }
  }
  function showRespawn() {
    effects.querySelectorAll('.respawn-message').forEach(message=>message.remove());
    const message=document.createElement('canvas');
    message.className='respawn-message';
    window.mayflyBitmapText.type([[message,'다시 처음으로 돌아왔다.']]);
    effects.append(message);
    setTimeout(()=>message.remove(),5000);
  }
  function reset() {
    remaining = initialSeconds(); elapsed = 0;
    effects.replaceChildren();
    render();
  }
  window.addEventListener('mayfly-story-read', () => {
    remaining += TRIGGER_BONUS;
    render();
  });
  render();
  return {
    get remaining() { return remaining; },
    reset,
    setRemaining(value) {
      if(!Number.isInteger(value)||value<0||value>86400)throw Error('0~86400 사이의 정수 초를 입력해 주세요.');
      remaining=value;elapsed=0;render();
    },
    showRespawn,
    position(x, y) {
      effects.style.transform = `translate3d(${x + 40}px, ${y - 24}px, 0)`;
    },
    update(dt) {
      if (!Number.isFinite(dt) || dt <= 0) return remaining === 0;
      elapsed += dt;
      const seconds = Math.floor(elapsed + 1e-9);
      if (seconds > 0) {
        elapsed = Math.max(0, elapsed - seconds);
        remaining = Math.max(0, remaining - seconds);
        render();
      }
      return remaining === 0;
    },
  };
})();
