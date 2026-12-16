"use strict";

// Render each synthesized cue once per sample rate, then normalize its actual waveform.
const sceneCueBuffers = new Map();
window.midgePlaySceneCue = async (playback, name, seconds, render) => {
  const key = name + '/' + playback.sampleRate;
  if (!sceneCueBuffers.has(key)) {
    const offline = new OfflineAudioContext(1, Math.ceil(seconds * playback.sampleRate), playback.sampleRate);
    render(offline);
    sceneCueBuffers.set(key, offline.startRendering().then(buffer => {
      const samples = buffer.getChannelData(0);
      let peak = 0;
      for (const value of samples) peak = Math.max(peak, Math.abs(value));
      if (peak > 0) {
        const scale = 10 ** (-12 / 20) / peak;
        for (let i = 0; i < samples.length; i++) samples[i] *= scale;
      }
      return buffer;
    }).catch(error => { sceneCueBuffers.delete(key); throw error; }));
  }
  const buffer = await sceneCueBuffers.get(key);
  if (playback.state === 'closed') return;
  const source = playback.createBufferSource();
  source.buffer = buffer;
  source.connect(window.midgeSound.output(playback));
  source.start();
  return source;
};

window.midgeCreateSceneSound = playback => kind =>
  window.midgePlaySceneCue(playback, kind, 0.56, context => {
    const output = context.destination;
    const noise = context.createBuffer(1, Math.ceil(context.sampleRate * 0.55), context.sampleRate);
    const samples = noise.getChannelData(0);
    for (let index = 0; index < samples.length; index++) samples[index] = Math.random() * 2 - 1;

    function playWiper() {
      const now = context.currentTime;
      const strokes = [
        { offset: 0, duration: 0.18, from: 700, to: 1900 },
        { offset: 0.15, duration: 0.19, from: 1750, to: 540 },
      ];
      for (const { offset, duration, from, to } of strokes) {
        const start = now + offset;
        const end = start + duration;
        const friction = context.createBufferSource();
        const filter = context.createBiquadFilter();
        const squeak = context.createOscillator();
        const squeakLevel = context.createGain();
        const volume = context.createGain();

        friction.buffer = noise;
        filter.type = "bandpass";
        filter.Q.value = 2.5;
        filter.frequency.setValueAtTime(from, start);
        filter.frequency.exponentialRampToValueAtTime(to, end);

        squeak.type = "triangle";
        squeak.frequency.setValueAtTime(from * 0.75, start);
        squeak.frequency.exponentialRampToValueAtTime(to * 0.75, end);
        squeakLevel.gain.value = 0.09;
        volume.gain.setValueAtTime(0.001, start);
        volume.gain.linearRampToValueAtTime(0.25, start + duration * 0.3);
        volume.gain.exponentialRampToValueAtTime(0.001, end);

        friction.connect(filter).connect(volume);
        squeak.connect(squeakLevel).connect(volume);
        volume.connect(output);
        friction.start(start, Math.random() * 0.15, duration);
        squeak.start(start);
        squeak.stop(end);
      }
    }

    if (kind === "wipe") {
      playWiper();
      return;
    }
    const isSnap = kind === "snap";
    const times = isSnap ? [0] : [0, 0.045, 0.11, 0.18];
    times.forEach((offset, index) => {
      const start = context.currentTime + offset;
      const duration = isSnap ? 0.045 : 0.075;
      const source = context.createBufferSource();
      const filter = context.createBiquadFilter();
      const volume = context.createGain();
      source.buffer = noise;
      filter.type = "bandpass";
      filter.Q.value = 1;
      filter.frequency.setValueAtTime(2200 - index * 280, start);
      filter.frequency.exponentialRampToValueAtTime(360, start + duration);
      volume.gain.setValueAtTime(0.001, start);
      volume.gain.linearRampToValueAtTime(0.22, start + 0.006);
      volume.gain.exponentialRampToValueAtTime(0.001, start + duration);
      source.connect(filter).connect(volume).connect(output);
      source.start(start, Math.random() * 0.15, duration);
    });
  });
