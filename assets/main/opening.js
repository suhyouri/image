'use strict';
(async () => {
  const opening = document.getElementById('opening');
  const caption = document.getElementById('opening-caption');
  const canvas = caption.querySelector('canvas');
  const accessibleText = caption.querySelector('span');
  const eye = opening.querySelector('img');
  const pixel = document.getElementById('opening-pixel');
  const lines = [
    '‘눈에 하루살이가 들어갔어!’',
    '눈에 들어간 하루살이 . . .',
    '여기서 나갈 길을 찾을 수 있을까?',
  ];
  const hold = milliseconds => new Promise(resolve => setTimeout(resolve, milliseconds));
  const showLine = text => {
    accessibleText.textContent = text;
    return new Promise(resolve => window.mayflyBitmapText.type([[canvas, text]], resolve));
  };

  await eye.decode().catch(() => {});
  eye.hidden = false;
  pixel.hidden = false;

  const path = [
    [[90, 82], [78, 83], [66, 70], [59, 54]],
    [[59, 54], [55, 41], [62, 42], [63, 48]],
    [[63, 48], [65, 53], [61, 54], [59, 54]],
    [[59, 54], [52, 57], [48, 45], [41, 33]],
  ];
  const points = path.flatMap(curve => Array.from({ length: 21 }, (_, index) => {
    const t = index / 20;
    const u = 1 - t;
    const weights = [u ** 3, 3 * u ** 2 * t, 3 * u * t ** 2, t ** 3];
    const [x, y] = [0, 1].map(axis =>
      curve.reduce((value, point, i) => value + point[axis] * weights[i], 0),
    );
    return { left: `${x}%`, top: `${y}%` };
  }));
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) {
    Object.assign(pixel.style, points.at(-1));
  } else {
    await pixel.animate(points, { duration: 1800, fill: 'forwards' }).finished;
  }
  caption.hidden = false;
  await showLine(lines[0]);
  await hold(650);
  await window.mayflyWorld.closeOpeningEye();
  pixel.hidden = true;
  eye.hidden = true;
  for (const text of lines.slice(1)) {
    await showLine(text);
    await hold(2500);
  }
  caption.classList.add('chapter-title');
  await showLine('1단계: 곧 나을거야');
  await hold(1700);
  opening.hidden = true;
  window.mayflyHome.start();
})();
