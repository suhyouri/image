'use strict';
window.midgeChapterCaptions = ({ music, captions, introTitle, endingTitle, typeIntroTitle = true, introTitleHoldMs = 2000, maxLineLength = 24, beforeIntro, beforeCaptions, beforeCaption, beforeEnding, preview, subtitleRenderer = window.midgeBitmapText, titleRenderer = window.midgeBitmapText, introRenderer = titleRenderer, onComplete }) => {
  const subtitles = document.getElementById('subtitles');
  const chapterTitle = document.getElementById('chapter-title');
  const origin = location.protocol === 'file:' ? '*' : location.origin;
  const hold = ms => new Promise(resolve => setTimeout(resolve, ms));

  function wrapCaption(text, limit = maxLineLength) {
    const rows = [];
    let row = '';
    for (const word of text.split(' ')) {
      if (row && row.length + word.length + 1 > limit) {
        rows.push(row);
        row = '';
      }
      row = row ? row + ' ' + word : word;
    }
    rows.push(row);
    return rows;
  }

  function renderCaption(element, rows, typed = true, renderer = element === subtitles ? subtitleRenderer : titleRenderer) {
    element.setAttribute('aria-label', rows.join(' '));
    element.replaceChildren();
    const parts = rows.map(rowText => {
      const canvas = document.createElement('canvas');
      canvas.setAttribute('aria-hidden', 'true');
      element.append(canvas);
      return [canvas, rowText];
    });
    if (typed) {
      return new Promise(resolve => renderer.type(parts, resolve));
    }
    for (const [canvas, text] of parts) renderer.draw(canvas, text);
  }

  function pagesFor(text) {
    if (subtitleRenderer.wrapRows) return subtitleRenderer.wrapRows(text).map(row => [row]);
    const lines = text.split(/<br\s*\/?>|\r?\n/i);
    const rows = lines.flatMap(line => wrapCaption(line.trim()));
    return lines.length > 1 ? [rows] : rows.map(row => [row]);
  }

  function readingTime(rows) {
    return Math.max(1400, rows.reduce((total, row) => total + row.length, 0) * 45);
  }

  async function showTitle(text, typed = true, renderer = titleRenderer, kind = 'ending', holdMs = 2000) {
    subtitles.hidden = true;
    chapterTitle.hidden = false;
    chapterTitle.dataset.titleKind = kind;
    await renderCaption(chapterTitle, wrapCaption(text, 30), typed, renderer);
    await hold(holdMs);
    chapterTitle.hidden = true;
  }

  async function playCaptions() {
    if (introTitle) await showTitle(introTitle, typeIntroTitle, introRenderer, 'intro', introTitleHoldMs);
    await beforeCaptions?.();
    subtitles.hidden = false;
    for (const text of captions) {
      await beforeCaption?.(text);
      for (const page of pagesFor(text)) {
        await renderCaption(subtitles, page);
        await hold(readingTime(page));
      }
    }
    await beforeEnding?.();
    if (endingTitle) await showTitle(endingTitle);
  }

  async function play() {
    await beforeIntro?.();
    music?.fadeIn();
    if (preview) {
      const pages = captions.flatMap(text =>
        pagesFor(text).map(rows => ({ text, rows, hold: readingTime(rows) }))
      );
      await preview({ pages, endingRows: endingTitle ? wrapCaption(endingTitle, 30) : [] });
    } else {
      await playCaptions();
    }
    if (window.parent === window) music?.fadeOut();
    await onComplete?.();
    if (window.parent !== window) {
      window.parent.postMessage({ type: 'midge-chapter-transition-ended' }, origin);
    }
  }

  if (window.parent === window) {
    play();
  } else {
    function start(event) {
      if (event.source !== window.parent || event.data?.type !== 'midge-chapter-captions-start') return;
      window.removeEventListener('message', start);
      play();
    }
    window.addEventListener('message', start);
    window.parent.postMessage({ type: 'midge-chapter-transition-ready' }, origin);
  }
};
