import { computeSpectrogram } from './analyze';
import type { TimePitchViewport } from './scale';

interface JobMessage {
  samples: Float32Array;
  sampleRate: number;
  viewport: TimePitchViewport;
  fftSize: number;
  hopSize: number;
}

interface ProgressMessage {
  type: 'progress';
  fraction: number;
}

interface DoneMessage {
  type: 'done';
  levels: Uint8Array;
  width: number;
  height: number;
}

interface WorkerScope {
  onmessage: ((event: MessageEvent<JobMessage>) => void) | null;
  postMessage(message: unknown, transfer?: Transferable[]): void;
}

const scope = self as unknown as WorkerScope;

scope.onmessage = (event: MessageEvent<JobMessage>) => {
  const { samples, sampleRate, viewport, fftSize, hopSize } = event.data;
  const result = computeSpectrogram({ samples, sampleRate, viewport, fftSize, hopSize }, (fraction) => {
    const progress: ProgressMessage = { type: 'progress', fraction };
    scope.postMessage(progress);
  });
  const done: DoneMessage = { type: 'done', levels: result.levels, width: result.width, height: result.height };
  scope.postMessage(done, [result.levels.buffer]);
};
