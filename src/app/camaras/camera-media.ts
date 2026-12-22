const origin = 'https://video.barlamarbella.com';

export function attachCameraMedia(video: HTMLVideoElement, stream: string, onFailure: () => void) {
  const local = new URL(stream, location.origin);
  const camera = local.searchParams.get('camera');
  if (local.origin !== location.origin || local.pathname !== '/api/cameras/live' ||
      (camera !== 'reolink' && camera !== 'eyetoy')) {
    onFailure();
    return () => {};
  }

  const mime = 'video/mp4; codecs="' + (camera === 'reolink' ? 'avc1.640029' : 'avc1.420029') + '"';
  const managed = (window as Window & { ManagedMediaSource?: typeof MediaSource }).ManagedMediaSource;
  const MSE = [window.MediaSource, managed].find((candidate) => candidate?.isTypeSupported(mime));
  if (!MSE) {
    video.src = local.href;
    return () => {};
  }
  const controller = new AbortController();
  const { signal } = controller;
  const source = new MSE();
  const objectUrl = URL.createObjectURL(source);

  function operation(buffer: SourceBuffer, fn: () => void) {
    return new Promise<void>((resolve, reject) => {
      const cleanup = () => {
        buffer.removeEventListener('updateend', success);
        buffer.removeEventListener('error', failure);
        signal.removeEventListener('abort', failure);
      };
      const success = () => { cleanup(); resolve(); };
      const failure = () => { cleanup(); reject(new Error('camera buffer')); };
      if (signal.aborted) { failure(); return; }
      buffer.addEventListener('updateend', success, { once: true });
      buffer.addEventListener('error', failure, { once: true });
      signal.addEventListener('abort', failure, { once: true });
      try { fn(); } catch { failure(); }
    });
  }

  source.addEventListener('sourceopen', () => {
    void (async () => {
      const buffer = source.addSourceBuffer(mime);
      local.searchParams.set('format', 'lease');
      const authorized = await fetch(local, { signal, cache: 'no-store', credentials: 'same-origin', redirect: 'error' });
      if (!authorized.ok) throw new Error('camera authorization');
      const payload = await authorized.json();
      const url = new URL(payload.url);
      if (url.origin !== origin || url.username || url.password || url.hash ||
          url.pathname !== '/api/camera-live' || url.searchParams.get('camera') !== camera ||
          [...url.searchParams.keys()].length !== 2 ||
          url.searchParams.getAll('lease').length !== 1 ||
          !/^[A-Za-z0-9_-]{20,256}$/.test(url.searchParams.get('lease') ?? '')) throw new Error('camera lease');
      const response = await fetch(url, { signal, credentials: 'omit', redirect: 'error', referrerPolicy: 'no-referrer' });
      if (!response.ok || !response.body || !response.headers.get('Content-Type')?.startsWith('video/mp4')) {
        throw new Error('camera stream');
      }
      const reader = response.body.getReader();
      try {
        while (!signal.aborted) {
          const { value, done } = await reader.read();
          if (done) break;
          if (!value.byteLength) continue;
          await operation(buffer, () => buffer.appendBuffer(new Uint8Array(value)));
          if (buffer.buffered.length > 0) {
            const start = buffer.buffered.start(0);
            if (video.currentTime < start) video.currentTime = start;
            if (video.currentTime - start > 20) {
              await operation(buffer, () => buffer.remove(start, video.currentTime - 8));
            }
          }
        }
        if (!signal.aborted && source.readyState === 'open') source.endOfStream();
      } finally {
        await reader.cancel().catch(() => {});
        reader.releaseLock();
      }
    })().catch(() => { if (!signal.aborted) onFailure(); });
  }, { once: true, signal });
  video.src = objectUrl;

  return () => {
    controller.abort();
    URL.revokeObjectURL(objectUrl);
  };
}
