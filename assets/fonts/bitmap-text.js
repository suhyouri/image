'use strict';
window.midgeBitmapText = (() => {
  const font = window.MIDGE_BITSY_FONT;
  const characterDelayMs = 150;
  function draw(canvas, value) {
    const characters = Array.from(value.normalize('NFC').replace(/\s*\n\s*/g, ' '));
    canvas.width = Math.max(1, characters.length * font.width);
    canvas.height = font.height;
    const context = canvas.getContext('2d');
    const pixels = context.createImageData(canvas.width, canvas.height);
    characters.forEach((character, index) => {
      const rows = font.glyphs[character.codePointAt(0)] || font.glyphs[0];
      for (let y = 0; y < font.height; y++) {
        for (let x = 0; x < font.width; x++) {
          if ((rows[y] >>> (font.width - 1 - x)) & 1) {
            const offset = (y * canvas.width + index * font.width + x) * 4;
            pixels.data[offset] = pixels.data[offset + 1] = pixels.data[offset + 2] = pixels.data[offset + 3] = 255;
          }
        }
      }
    });
    context.putImageData(pixels, 0, 0);
  }
  function type(parts, onComplete) {
    const letters = parts.map(([canvas, text]) => {
      draw(canvas, text);
      canvas.style.clipPath = 'inset(0 100% 0 0)';
      return { canvas, count: canvas.width / font.width };
    });
    let part = 0;
    let shown = 0;
    let timer;
    function reveal() {
      const { canvas, count } = letters[part];
      shown++;
      if (shown >= count) {
        canvas.style.clipPath = '';
        part++;
        shown = 0;
      } else {
        canvas.style.clipPath = `inset(0 ${100 * (count - shown) / count}% 0 0)`;
      }
      if (part === letters.length) onComplete?.();
      else timer = setTimeout(reveal, characterDelayMs);
    }
    if (letters.length) timer = setTimeout(reveal, characterDelayMs);
    else onComplete?.();
    return () => clearTimeout(timer);
  }
  const title = document.getElementById('title-pixels');
  if (title) draw(title, document.getElementById('site-title').getAttribute('aria-label'));
  return { draw, type, characterDelayMs };
})();
