'use strict';
window.mayflyChapterCaptions = ({ captions, introTitle, endingTitle, beforeCaptions, beforeEnding }) => {
  const subtitles = document.getElementById('subtitles');
  const chapterTitle = document.getElementById('chapter-title');
  const origin = location.protocol === 'file:' ? '*' : location.origin;
  const hold = ms => new Promise(resolve => setTimeout(resolve, ms));

  function wrapCaption(text) {
    const rows = [];
    let row = '';
    for (const word of text.split(' ')) {
      if (row && row.length + word.length + 1 > 30) {
        rows.push(row);
        row = '';
      }
      row = row ? row + ' ' + word : word;
    }
    rows.push(row);
    return rows;
  }

  function typeCaption(element, rows) {
    element.setAttribute('aria-label', rows.join(' '));
    element.replaceChildren();
    const parts = rows.map(rowText => {
      const canvas = document.createElement('canvas');
      canvas.setAttribute('aria-hidden', 'true');
      element.append(canvas);
      return [canvas, rowText];
    });
    return new Promise(resolve => window.mayflyBitmapText.type(parts, resolve));
  }

  async function showTitle(text) {
    subtitles.hidden = true;
    chapterTitle.hidden = false;
    await typeCaption(chapterTitle, wrapCaption(text));
    await hold(2000);
    chapterTitle.hidden = true;
  }

  async function play() {
    if (introTitle) await showTitle(introTitle);
    await beforeCaptions?.();
    subtitles.hidden = false;
    for (const text of captions) {
      for (const row of wrapCaption(text)) {
        await typeCaption(subtitles, [row]);
        await hold(Math.max(1400, row.length * 45));
      }
    }
    await beforeEnding?.();
    if (endingTitle) await showTitle(endingTitle);
    if (window.parent !== window) {
      window.parent.postMessage({ type: 'mayfly-chapter-transition-ended' }, origin);
    }
  }

  if (window.parent === window) {
    play();
  } else {
    function start(event) {
      if (event.source !== window.parent || event.data?.type !== 'mayfly-chapter-captions-start') return;
      window.removeEventListener('message', start);
      play();
    }
    window.addEventListener('message', start);
    window.parent.postMessage({ type: 'mayfly-chapter-transition-ready' }, origin);
  }
};
