'use strict';

window.midgeTransitionPreview = ({ pages, endingRows, introDuration, visuals, subtitleRenderer = window.midgeBitmapText, titleRenderer = window.midgeBitmapText, introRenderer = titleRenderer, onPlaybackChange }) => {
  const video = document.getElementById('preview-video');
  const toolbar = document.getElementById('timeline');
  const range = document.getElementById('preview-position');
  const playButton = document.getElementById('preview-play');
  const exitButton = document.getElementById('preview-exit');
  const time = document.getElementById('preview-time');
  const intro = document.getElementById('light-title');
  const subtitles = document.getElementById('subtitles');
  const title = document.getElementById('chapter-title');
  const { characterDelayMs } = window.midgeBitmapText;
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
  const characters = row => Array.from(row.normalize('NFC')).length;
  const typingDuration = rows => rows.reduce((ms, row) => ms + characters(row) * characterDelayMs, 0);

  let visual = visuals[0];
  let visualStart = 0;
  let duration = introDuration;
  const cues = [{ start: 0, end: introDuration, element: intro, visual, visualStart }];
  for (const { text, rows, hold } of pages) {
    const next = visuals.find(clip => clip.cue === text);
    if (next && next !== visual) {
      visual = next;
      visualStart = duration;
    }
    const start = duration;
    duration += typingDuration(rows) + hold;
    cues.push({ start, end: duration, element: subtitles, rows, visual, visualStart });
  }
  const endingStart = duration;
  duration += typingDuration(endingRows) + 2000;
  cues.push({ start: endingStart, end: duration, element: title, rows: endingRows });
  introRenderer.draw(intro.querySelector('canvas'), intro.getAttribute('aria-label'));

  let position = 0;
  let startedAt = performance.now();
  let playing = true;
  let frame;
  let currentCue;
  let currentVisual;
  let renderedRows = [];
  let layoutSize;

  function showText(cue, elapsed) {
    const size = `${window.innerWidth}:${window.innerHeight}`;
    if (cue !== currentCue || size !== layoutSize) {
      currentCue = cue;
      layoutSize = size;
      intro.hidden = cue.element !== intro;
      subtitles.hidden = cue.element !== subtitles;
      title.hidden = cue.element !== title;
      const rows = cue.rows ?? [];
      renderedRows = rows.map(row => {
        const canvas = document.createElement('canvas');
        canvas.setAttribute('aria-hidden', 'true');
        const renderer = cue.element === subtitles ? subtitleRenderer : titleRenderer;
        renderer.draw(canvas, row);
        return { canvas, text: row, renderer, length: characters(row) };
      });
      if (cue.rows) {
        cue.element.setAttribute('aria-label', cue.rows.join(' '));
        cue.element.replaceChildren(...renderedRows.map(row => row.canvas));
      }
    }

    let visible = Math.floor(elapsed / characterDelayMs);
    for (const { canvas, text, renderer, length } of renderedRows) {
      if (renderer.reveal) {
        renderer.reveal(canvas, text, Math.min(length, visible));
      } else {
        const remaining = 100 * Math.max(0, length - visible) / Math.max(1, length);
        canvas.style.clipPath = remaining ? `inset(0 ${remaining}% 0 0)` : '';
      }
      visible = Math.max(0, visible - length);
    }
  }

  function showVideo(cue, offset) {
    const clip = cue.visual;
    video.hidden = !clip;
    if (!clip) {
      video.pause();
      return;
    }
    if (clip !== currentVisual) {
      currentVisual = clip;
      video.toggleAttribute('data-midge', Boolean(clip.midge));
      video.loop = Boolean(clip.loop);
      video.src = `./scenes/transition_01/preview/${clip.file}.webm`;
    }

    video.style.scale = clip.zoomDuration && !reducedMotion.matches
      ? String(1 + 0.35 * Math.min(1, offset / clip.zoomDuration))
      : '';
    if (!Number.isFinite(video.duration) || video.duration <= 0) return;

    const seconds = offset / 1000;
    const target = clip.loop ? seconds % video.duration : Math.min(seconds, video.duration);
    const shouldPlay = playing && (clip.loop || seconds < video.duration);
    const drift = Math.abs(video.currentTime - target);
    if (drift > (shouldPlay && !video.paused ? 0.25 : 0.001)) video.currentTime = target;
    if (shouldPlay && video.paused) video.play().catch(() => {});
    if (!shouldPlay && !video.paused) video.pause();
  }

  function formatTime(ms) {
    const seconds = Math.floor(ms / 1000);
    return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
  }

  function render() {
    const cue = cues.find(entry => position < entry.end) ?? cues.at(-1);
    showText(cue, position - cue.start);
    showVideo(cue, position - (cue.visualStart ?? position));
    range.value = position;
    time.textContent = cue.visual && video.error
      ? '미리보기 영상 로드 실패'
      : `${formatTime(position)} / ${formatTime(duration)}`;
    playButton.textContent = playing ? '일시정지' : position === duration ? '다시 재생' : '재생';
  }

  function tick(now) {
    position = Math.min(duration, Math.max(0, now - startedAt));
    if (position === duration) {
      playing = false;
      onPlaybackChange?.(false);
    }
    render();
    if (playing) frame = requestAnimationFrame(tick);
  }

  function pause() {
    playing = false;
    onPlaybackChange?.(false);
    cancelAnimationFrame(frame);
    video.pause();
  }

  range.max = duration;
  toolbar.hidden = false;
  exitButton.hidden = window.parent === window;
  range.addEventListener('input', () => {
    pause();
    position = range.valueAsNumber;
    render();
  });
  playButton.addEventListener('click', () => {
    if (playing) {
      pause();
      render();
      return;
    }
    if (position === duration) position = 0;
    startedAt = performance.now() - position;
    playing = true;
    onPlaybackChange?.(true);
    render();
    frame = requestAnimationFrame(tick);
  });
  video.addEventListener('loadedmetadata', render);
  video.addEventListener('error', render);

  render();
  frame = requestAnimationFrame(tick);
  return new Promise(resolve => {
    exitButton.addEventListener('click', () => {
      pause();
      video.hidden = true;
      toolbar.hidden = true;
      video.removeEventListener('loadedmetadata', render);
      video.removeEventListener('error', render);
      resolve();
    }, { once: true });
  });
};
