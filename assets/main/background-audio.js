'use strict';

(() => {
  const backgroundLevel = 0.18;
  const dialogueLevel = backgroundLevel * 0.15;
  const dialogue = document.getElementById('dialogue');
  const fadeDuration = 1;
  let context;
  const inGame = () => !window.midgeHome?.waiting;
  const audioContext = () => context ??= new AudioContext();
  // Native media playback also works when index.html is opened via file://.
  // Fetching a local WAV or routing it through MediaElementSource is restricted.
  const background = window.midgeSound.audio('./assets/audio/background-loop.wav');
  background.preload = 'auto';
  background.loop = true;
  background.volume = 0;
  // Disable pitch correction so higher playback rates raise pitch and tempo together.
  background.preservesPitch = false;
  background.webkitPreservesPitch = false;
  const stagePlaybackRates = [0.9, 1, 2 ** (2 / 12), 2 ** (4 / 12)];
  const pitchFadeDuration = 0.7;
  let pitchFrame;
  let fadeFrame;

  function setBackgroundStage(stage, immediate = false) {
    const target = stagePlaybackRates[stage - 1];
    if (target === undefined) return;
    cancelAnimationFrame(pitchFrame);
    if (immediate) {
      background.playbackRate = target;
      return;
    }
    const from = background.playbackRate;
    const started = performance.now();
    function tick(now) {
      const progress = Math.max(0, Math.min(1, (now - started) / (pitchFadeDuration * 1000)));
      background.playbackRate = from * (target / from) ** progress;
      if (progress < 1) pitchFrame = requestAnimationFrame(tick);
    }
    tick(started);
  }
  window.addEventListener('midge-stage-change', event => {
    setBackgroundStage(event.detail.stage);
  });
  setBackgroundStage(window.midgeWorld?.stage ?? 1, true);

  function fadeBackgroundTo(level) {
    cancelAnimationFrame(fadeFrame);
    const from = background.volume;
    const started = performance.now();
    function tick(now) {
      const progress = Math.max(0, Math.min(1, (now - started) / (fadeDuration * 1000)));
      background.volume = from + (level - from) * progress;
      if (progress < 1) fadeFrame = requestAnimationFrame(tick);
    }
    tick(started);
  }

  function playBackground() {
    if (!inGame() || !background.paused) return;
    background.play().catch(error => {
      // Keep input listeners so a trusted gesture can retry denied autoplay.
      if (error.name !== 'NotAllowedError' && error.name !== 'AbortError')
        console.warn('Could not play background audio.', error);
    });
  }

  function syncBackgroundLevel() {
    if (!inGame()) return;
    const level = dialogue.hidden ? backgroundLevel : dialogueLevel;
    const chapterOpen = !document.getElementById("chapter-transition").hidden;
    fadeBackgroundTo(window.midgeMinigame.active || chapterOpen ? 0 : level);
  }

  background.addEventListener('playing', () => {
    if (!inGame()) {
      background.volume = 0;
      background.pause();
      return;
    }
    syncBackgroundLevel();
  });
  background.addEventListener('error', () => {
    console.warn('Could not load background audio.', background.error);
  });
  window.addEventListener('midge-minigame-state', syncBackgroundLevel);
  window.addEventListener('midge-dialogue', syncBackgroundLevel);
  window.addEventListener('midge-chapter-open', syncBackgroundLevel);
  window.addEventListener('midge-chapter-fade-out', () => fadeBackgroundTo(0));

  function resumeAudio() {
    if (!inGame()) return;
    const audio = audioContext();
    if (audio.state !== 'running') audio.resume().catch(() => {});
    playBackground();
  }

  window.addEventListener('pointerup', resumeAudio);
  window.addEventListener('keydown', resumeAudio);

  const triggerClips = Array.from({ length: 4 }, (_, index) => {
    const clip = window.midgeSound.audio();
    clip.preload = 'auto';
    clip.src = `./assets/audio/trigger_0${index}.aac`;
    clip.addEventListener('playing', () => {
      if (!inGame()) { clip.volume = 0; clip.pause(); }
    });
    return clip;
  });
  let activeTriggerClip;
  const deathClip = window.midgeSound.audio('./assets/audio/burnt.aac');
  deathClip.preload = 'auto';
  deathClip.addEventListener('playing', () => {
    if (!inGame()) { deathClip.volume = 0; deathClip.pause(); }
  });
  window.addEventListener('midge-death', () => {
    if (!inGame()) return;
    activeTriggerClip?.pause();
    deathClip.currentTime = 0;
    deathClip.volume = 1;
    deathClip.play().catch(error => {
      if (error.name !== 'AbortError') console.warn('Could not play death sound.', error);
    });
  });
  window.addEventListener('midge-text-trigger', () => {
    if (!inGame()) return;
    const clip = triggerClips[Math.floor(Math.random() * triggerClips.length)];
    if (clip !== activeTriggerClip) activeTriggerClip?.pause();
    activeTriggerClip = clip;
    clip.currentTime = 0;
    clip.volume = 1;
    clip.play().catch(error => {
      if (error.name !== 'AbortError') console.warn('Could not play text trigger sound.', error);
    });
  });

  let playSceneSound;
  function stopAudio() {
    cancelAnimationFrame(fadeFrame);
    cancelAnimationFrame(pitchFrame);
    background.volume = 0;
    background.pause();
    background.currentTime = 0;
    setBackgroundStage(window.midgeWorld?.stage ?? 1, true);
    triggerClips.forEach(clip => {
      clip.volume = 0;
      clip.pause();
      clip.currentTime = 0;
    });
    activeTriggerClip = undefined;
    deathClip.volume = 0;
    deathClip.pause();
    deathClip.currentTime = 0;
    // Closing discards any scheduled effects so they cannot resume in a later game.
    if (context && context.state !== 'closed') context.close().catch(() => {});
    context = undefined;
    playSceneSound = undefined;
  }
  window.addEventListener('midge-home-state', () => {
    if (inGame()) resumeAudio();
    else stopAudio();
  });
  const sceneOrigin = location.protocol === 'file:' ? 'null' : location.origin;
  const frame = document.getElementById('minigame-frame');
  const sceneSounds = {
    './scene_10.html': ['rip', 'wipe'],
    './scene_12.html': ['snap'],
  };
  window.addEventListener('message', event => {
    if (!inGame()) return;
    const scene = frame.getAttribute('src');
    if (event.source !== frame.contentWindow ||
        event.origin !== sceneOrigin ||
        event.data?.type !== 'midge-scene-sound' ||
        !sceneSounds[scene]?.includes(event.data.kind)) return;

    const audio = audioContext();
    const requestedAt = performance.now();
    function play() {
      if (!inGame() || context !== audio || performance.now() - requestedAt > 500 ||
          frame.getAttribute('src') !== scene) return;
      playSceneSound ??= window.midgeCreateSceneSound(audio);
      playSceneSound(event.data.kind);
    }
    if (audio.state === 'running') play();
    else audio.resume().then(play).catch(() => {});
  });

  if (inGame()) playBackground();
  else stopAudio();
})();
