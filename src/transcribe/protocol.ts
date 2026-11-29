export interface TranscribeRequest {
  type: 'transcribe';
  id: number;
  samples: Float32Array;
  sampleRate: number;
  modelUrl: string;
  wasmPrefix: string;
}

export type TranscribeStage = 'model' | 'infer';

export type WorkerResponse =
  | { type: 'progress'; id: number; stage: TranscribeStage; fraction: number }
  | {
      type: 'result';
      id: number;
      frames: Float32Array;
      onsets: Float32Array;
      frameCount: number;
      bins: number;
    }
  | { type: 'error'; id: number; message: string };
