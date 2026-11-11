'use strict';

// Decode unsupported local videos in a worker, so large files stay off the UI thread.
window.gifVideoDecoder = (() => {
  const vendorUrl = new URL('./vendor/ffmpeg-core-0.12.10.js', document.currentScript.src);
  let workerPromise;
  let requestId = 0;

  function decoderWorker() {
    let corePromise;

    async function initialize(wasmGzip) {
      const compressed = Uint8Array.from(atob(wasmGzip), byte => byte.charCodeAt(0));
      const stream = new Blob([compressed]).stream().pipeThrough(new DecompressionStream('gzip'));
      const wasmBinary = await new Response(stream).arrayBuffer();
      const core = await createFFmpegCore({ wasmBinary });
      core.FS.mkdir('/input');
      core.FS.mkdir('/frames');
      return core;
    }

    self.onmessage = async ({ data }) => {
      if (data.wasmGzip) {
        corePromise = initialize(data.wasmGzip);
        return;
      }
      const { id, file, interval, offset, limit, firstOnly, maxSize } = data;
      let diagnostic = '';
      try {
        const core = await corePromise;
        core.setLogger(({ message }) => { diagnostic = message; });
        const { FS } = core;
        const input = '/input/video';
        FS.mount(FS.filesystems.WORKERFS, { blobs: [{ name: 'video', data: file }] }, '/input');
        try {
          core.ffprobe('-v', 'error', '-select_streams', 'v:0', '-show_streams', '-show_format',
            '-of', 'json', '-o', '/metadata.json', input);
          core.reset();
          const { streams, format } = JSON.parse(FS.readFile('/metadata.json', { encoding: 'utf8' }));
          const [stream] = streams;
          const rotation = stream.side_data_list?.find(side => 'rotation' in side)?.rotation ?? 0;
          const turned = Math.abs(rotation) % 180 === 90;
          const width = turned ? stream.height : stream.width;
          const height = turned ? stream.width : stream.height;
          const duration = Number(stream.duration ?? format.duration) * 1000;
          if (!firstOnly && Number.isFinite(duration) && Math.ceil(duration / interval) > limit + offset) {
            self.postMessage({ id, tooMany: true });
            return;
          }

          const scale = `scale=w='min(${maxSize},iw)':h='min(${maxSize},ih)':force_original_aspect_ratio=decrease`;
          const filters = firstOnly ? scale : `fps=fps=1000/${interval}:start_time=0:round=up,trim=start_frame=${offset},${scale}`;
          const code = core.exec('-v', 'error', '-threads', '1', '-i', input, '-map', '0:v:0', '-an', '-sn',
            '-vf', filters, '-frames:v', String(firstOnly ? 1 : limit + 1), '-c:v', 'libwebp',
            '-quality', '82', '-compression_level', '2', '-threads', '1', '/frames/%04d.webp');
          core.reset();
          const names = FS.readdir('/frames').filter(name => name.endsWith('.webp')).sort();
          if (code !== 0 || !names.length) throw new Error('No video frames decoded');
          if (names.length > limit) {
            self.postMessage({ id, tooMany: true });
            return;
          }
          const frames = names.map(name => FS.readFile('/frames/' + name));
          self.postMessage({ id, width, height, duration, frames }, frames.map(frame => frame.buffer));
        } finally {
          FS.unmount('/input');
          if (FS.analyzePath('/metadata.json').exists) FS.unlink('/metadata.json');
          for (const name of FS.readdir('/frames').filter(name => name.endsWith('.webp'))) {
            FS.unlink('/frames/' + name);
          }
        }
      } catch (error) {
        self.postMessage({ id, error: [error.message, diagnostic].filter(Boolean).join(' · ') });
      }
    };
  }

  function getWorker() {
    if (!workerPromise) {
      workerPromise = new Promise((resolve, reject) => {
        const script = document.createElement('script');
        script.src = vendorUrl.href;
        script.onerror = () => reject(new Error('Video decoder could not be loaded'));
        script.onload = () => {
          try {
            const { code, wasmGzip } = window.gifFFmpegPayload;
            const url = URL.createObjectURL(new Blob([code, '\n;(', decoderWorker.toString(), ')();'], {
              type: 'text/javascript',
            }));
            try {
              const worker = new Worker(url);
              worker.addEventListener('error', () => {
                worker.terminate();
                workerPromise = undefined;
              });
              worker.postMessage({ wasmGzip });
              resolve(worker);
            } finally {
              URL.revokeObjectURL(url);
            }
          } catch (error) {
            reject(error);
          }
        };
        document.head.append(script);
      }).catch(error => {
        workerPromise = undefined;
        throw error;
      });
    }
    return workerPromise;
  }

  return {
    async extract(file, options) {
      const worker = await getWorker();
      return new Promise((resolve, reject) => {
        const id = ++requestId;
        const listeners = new AbortController();
        const settings = { signal: listeners.signal };
        worker.addEventListener('message', ({ data }) => {
          if (data.id !== id) return;
          listeners.abort();
          if (data.error) reject(new Error(data.error));
          else resolve(data);
        }, settings);
        worker.addEventListener('error', () => {
          listeners.abort();
          reject(new Error('Video decoder stopped'));
        }, settings);
        worker.postMessage({ id, file, ...options });
      });
    },
  };
})();
