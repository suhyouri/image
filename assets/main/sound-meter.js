'use strict';
(() => {
  // Each game frame taps into the meter owned by the main page.
  function meter() {
    try { return window.top.midgeLevelMeter; } catch { return null; }
  }

  const cleanups = new Set();
  let disposed = false;
  const tracked = new WeakSet();
  function track(element) {
    if (tracked.has(element)) return element;
    tracked.add(element);
    async function attach() {
      const host = meter();
      if (!host || element.paused) return;
      if (connected) return;
      const bus = await host.ready();
      if (!bus || element.paused || disposed) return;
      if (connected) return;
      const source = bus.context.createMediaElementSource(element);
      source.connect(bus);
      connected = true;
      cleanups.add(() => source.disconnect());
    }
    let connected = false;
    element.addEventListener('playing', attach);
    if (!element.paused) attach();
    return element;
  }
  const outputs = new WeakMap();
  const playbackContexts = new Set();
  window.addEventListener('midge-audio-input', () => {
    for (const context of playbackContexts) {
      if (context.state === 'closed') playbackContexts.delete(context);
      else if (context.state !== 'running') context.resume().catch(() => {});
    }
  });
  function output(context) {
    playbackContexts.add(context);
    const host = meter();
    if (!host) return context.destination;
    if (outputs.has(context)) return outputs.get(context);
    const node = context.createGain();
    node.connect(context.destination);
    outputs.set(context, node);
    // Synths keep their own playback clock. Only their monitoring copy crosses contexts.
    const stream = context.createMediaStreamDestination();
    node.connect(stream);
    let tap;
    function release() {
      cleanups.delete(release);
      tap?.disconnect();
      stream.stream.getTracks().forEach(track => track.stop());
      context.removeEventListener('statechange', onState);
    }
    function onState() { if (context.state === 'closed') release(); }
    cleanups.add(release);
    context.addEventListener('statechange', onState);
    host.ready().then(bus => {
      if (!bus || context.state === 'closed' || !stream.stream.active) return;
      tap = bus.context.createMediaStreamSource(stream.stream);
      tap.connect(host.analysis);
    });
    return node;
  }
  const effectGains = new WeakMap();
  let effectContext;
  function playEffect(element, ratio) {
    if (!Number.isFinite(ratio) || ratio < 0) throw new RangeError('효과음 배율은 0 이상의 숫자여야 합니다.');
    // Browsers restrict media-element audio routing for local file URLs.
    if (location.protocol === 'file:') {
      element.volume = Math.min(1, ratio);
      return element.play();
    }
    effectContext ??= new AudioContext();
    let gain = effectGains.get(element);
    if (!gain) {
      tracked.add(element); // The meter already receives this signal through output().
      gain = effectContext.createGain();
      effectContext.createMediaElementSource(element).connect(gain).connect(output(effectContext));
      effectGains.set(element, gain);
    }
    gain.gain.value = ratio;
    return Promise.all([element.play(), effectContext.resume()]);
  }
  window.midgeSound = { audio: (...args) => track(new Audio(...args)), output, playEffect };
  window.addEventListener('pagehide', event => {
    if (event.persisted) return;
    disposed = true;
    cleanups.forEach(fn => fn());
    cleanups.clear();
  });
  document.addEventListener('play', event => {
    if (event.target instanceof HTMLMediaElement) track(event.target);
  }, true);

  document.addEventListener('DOMContentLoaded', () => {
    if (window !== top) return;
    const slot = document.getElementById('sound-meter-slot');
    const enabled = document.body.dataset.sound ?? (/\/scene_\d+\.html$/.test(location.pathname) ? 'on' : 'off');
    if (enabled !== 'on') return;
    (slot || document.body).insertAdjacentHTML('beforeend', `<aside
          id="sound-meter"
          aria-label="게임 출력 레벨, 좌우 채널 dBFS"
          title="게임 출력 피크 · dBFS"
        >
          <div class="meter-track"><i class="meter-fill"></i></div>
          <div class="meter-track"><i class="meter-fill"></i></div>
          <div class="meter-scale" aria-hidden="true">
            <span>0</span><span>−12</span><span>−24</span><span>−36</span
            ><span>−48</span><span>−60</span>
          </div>
          <span>L</span><span>R</span><span>dBFS</span>
        </aside>`);
    const panel = document.getElementById('sound-meter');
    if (location.protocol === 'file:') {
      panel.textContent = 'localhost에서 레벨 측정';
      return;
    }
    let bus, analysis, channels, samples;
    const bars = panel.querySelectorAll('.meter-fill');
    const held = [0, 0];
    function draw() {
      channels.forEach((channel, index) => {
        channel.getFloatTimeDomainData(samples);
        let peak = 0;
        for (const value of samples) peak = Math.max(peak, Math.abs(value));
        const fraction = Math.max(0, Math.min(1, 1 + 20 * Math.log10(peak) / 60));
        held[index] = Math.max(fraction, held[index] - .025);
        bars[index].style.clipPath = 'inset(' + (100 * (1 - held[index])) + '% 0 0)';
      });
      requestAnimationFrame(draw);
    }
    window.midgeLevelMeter = {
      get analysis() { return analysis; },
      async ready() {
        if (!bus) {
          const context = new AudioContext();
          bus = context.createGain();
          bus.connect(context.destination);
          analysis = context.createGain();
          analysis.channelCount = 2;
          analysis.channelCountMode = 'explicit';
          bus.connect(analysis);
          const split = context.createChannelSplitter(2);
          analysis.connect(split);
          channels = [0, 1].map(i => {
            const analyser = context.createAnalyser();
            analyser.fftSize = 2048;
            split.connect(analyser, i);
            return analyser;
          });
          samples = new Float32Array(channels[0].fftSize);
          draw();
        }
        if (bus.context.state !== 'running') {
          try { await bus.context.resume(); } catch { return null; }
        }
        return bus;
      }
    };
  });
})();
