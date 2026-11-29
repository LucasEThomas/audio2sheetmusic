import type { TimePitchViewport } from './scale';

export interface SpectrogramProgress {
  (fraction: number): void;
}

let cancelPrevious: (() => void) | null = null;

/**
 * Runs the offline STFT off the main thread.
 * A later in-browser transcription model can live in a sibling worker.
 */
export function renderSpectrogram(
  samples: Float32Array,
  sampleRate: number,
  viewport: TimePitchViewport,
  onProgress?: SpectrogramProgress,
): Promise<Uint8Array> {
  cancelPrevious?.();
  const worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
  const copy = new Float32Array(samples);
  let settled = false;

  return new Promise((resolve, reject) => {
    const fail = (error: Error) => {
      if (settled) return;
      settled = true;
      worker.terminate();
      reject(error);
    };
    cancelPrevious = () => fail(new DOMException('Spectrogram cancelled', 'AbortError'));
    worker.onmessage = (event: MessageEvent<{ type: string; fraction?: number; levels?: Uint8Array }>) => {
      if (settled) return;
      if (event.data.type === 'progress' && typeof event.data.fraction === 'number') {
        onProgress?.(event.data.fraction);
      }
      if (event.data.type === 'done' && event.data.levels) {
        settled = true;
        cancelPrevious = null;
        worker.terminate();
        resolve(event.data.levels);
      }
    };
    worker.onerror = (event) => {
      fail(new Error(event.message || 'Spectrogram worker failed'));
    };
    worker.postMessage(
      {
        samples: copy,
        sampleRate,
        viewport,
        fftSize: 8192,
        hopSize: chooseHop(samples.length, sampleRate, viewport),
      },
      [copy.buffer],
    );
  });
}

function chooseHop(sampleCount: number, sampleRate: number, viewport: TimePitchViewport): number {
  const duration = Math.max(sampleCount / sampleRate, 0.001);
  const pixelsPerSecond = viewport.width / duration;
  const hop = Math.round(sampleRate / Math.max(pixelsPerSecond, 1));
  return Math.max(256, Math.min(2048, hop));
}
