"use strict";

window.midgeCreateSceneSound = (context) => {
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
      volume.connect(context.destination);
      friction.start(start, Math.random() * 0.15, duration);
      squeak.start(start);
      squeak.stop(end);
    }
  }

  return (kind) => {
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
      source.connect(filter).connect(volume).connect(context.destination);
      source.start(start, Math.random() * 0.15, duration);
    });
  };
};
