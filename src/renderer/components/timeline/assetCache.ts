/**
 * Loads thumbnail sprites (as images) and waveform peaks (Float32Array) for the timeline canvas.
 * Notifies listeners when something finishes loading so the canvas can redraw.
 */
const images = new Map<string, HTMLImageElement>();
const peaks = new Map<string, Float32Array | 'loading' | 'error'>();
const listeners = new Set<() => void>();

const notify = () => listeners.forEach((l) => l());

export function onAssetLoaded(cb: () => void): () => void {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

export function getImage(url: string): HTMLImageElement | null {
  let img = images.get(url);
  if (!img) {
    img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = notify;
    img.src = url;
    images.set(url, img);
  }
  return img.complete && img.naturalWidth > 0 ? img : null;
}

export function getPeaks(url: string): Float32Array | null {
  const p = peaks.get(url);
  if (p instanceof Float32Array) return p;
  if (p === undefined) {
    peaks.set(url, 'loading');
    fetch(url)
      .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(String(r.status)))))
      .then((buf) => {
        peaks.set(url, new Float32Array(buf));
        notify();
      })
      .catch(() => peaks.set(url, 'error'));
  }
  return null;
}
