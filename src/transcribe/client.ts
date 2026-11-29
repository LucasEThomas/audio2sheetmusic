import { localAssetUrl } from './assets';
import { normalizePeak, resampleToModelRate } from './audioPrep';
import { MODEL_SAMPLE_RATE, type ModelMatrices } from './constants';
import type { TranscribeStage, WorkerResponse } from './protocol';

export interface TranscribeProgress {
  stage: 'resample' | TranscribeStage;
  fraction: number;
}

export interface Transcriber {
  transcribe(
    samples: Float32Array,
    sampleRate: number,
    onProgress: (progress: TranscribeProgress) => void,
  ): Promise<ModelMatrices>;
  output(): ModelMatrices | null;
  clearOutput(): void;
  cancel(): void;
}

interface ActiveJob {
  id: number;
  reject: (error: Error) => void;
}

/**
 * Loads TensorFlow and the Basic Pitch weights in a worker the first time
 * audio is transcribed. Later files reuse that worker and the parsed model.
 */
export function createTranscriber(pageHref = window.location.href): Transcriber {
  const modelUrl = localAssetUrl(import.meta.env.BASE_URL, pageHref, 'models/basic-pitch/model.json');
  const wasmPrefix = localAssetUrl(import.meta.env.BASE_URL, pageHref, 'vendor/tfjs/');
  let worker: Worker | null = null;
  let requestId = 0;
  let cache: ModelMatrices | null = null;
  let active: ActiveJob | null = null;

  function ensureWorker(): Worker {
    if (worker) return worker;
    const created = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
    created.onerror = (event) => {
      if (worker !== created) return;
      worker = null;
      active?.reject(new Error(event.message || 'The transcription worker failed.'));
    };
    worker = created;
    return created;
  }

  function stopWorker(): void {
    const current = worker;
    worker = null;
    const job = active;
    active = null;
    job?.reject(abortError());
    current?.terminate();
  }

  return {
    output: () => cache,
    clearOutput() {
      cache = null;
    },
    cancel() {
      requestId += 1;
      cache = null;
      stopWorker();
    },
    transcribe(samples, sampleRate, onProgress) {
      const id = ++requestId;
      if (active) stopWorker();
      cache = null;
      onProgress({ stage: 'resample', fraction: 0 });
      return resampleToModelRate(normalizePeak(samples), sampleRate).then(
        (prepared) =>
          new Promise<ModelMatrices>((resolve, reject) => {
            if (id !== requestId) {
              reject(abortError());
              return;
            }
            const current = ensureWorker();
            let settled = false;
            const finishError = (error: Error) => {
              if (settled) return;
              settled = true;
              current.removeEventListener('message', onMessage);
              if (active?.id === id) active = null;
              reject(error);
            };
            const finishOk = (output: ModelMatrices) => {
              if (settled) return;
              settled = true;
              current.removeEventListener('message', onMessage);
              if (active?.id === id) active = null;
              resolve(output);
            };
            active = { id, reject: finishError };
            const onMessage = (event: MessageEvent<WorkerResponse>) => {
              const message = event.data;
              if (message.id !== id) return;
              if (message.type === 'progress') {
                onProgress({ stage: message.stage, fraction: message.fraction });
                return;
              }
              if (message.type === 'error') {
                finishError(new Error(message.message));
                return;
              }
              cache = {
                frames: message.frames,
                onsets: message.onsets,
                frameCount: message.frameCount,
                bins: message.bins,
              };
              finishOk(cache);
            };
            current.addEventListener('message', onMessage);
            const copy = prepared.slice();
            current.postMessage(
              {
                type: 'transcribe',
                id,
                samples: copy,
                sampleRate: MODEL_SAMPLE_RATE,
                modelUrl,
                wasmPrefix,
              },
              [copy.buffer],
            );
          }),
      );
    },
  };
}

function abortError(): DOMException {
  return new DOMException('Transcription cancelled', 'AbortError');
}
