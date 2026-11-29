/**
 * Spotify Basic Pitch inference, off the main thread.
 *
 * The windowing matches @spotify/basic-pitch 1.0.1 (Apache-2.0, Copyright 2022 Spotify AB):
 * 22050 Hz audio, 43844-sample windows, 30 frames of overlap trimmed from each window.
 * Contours are not collected; sheet music uses the semitone note head.
 * TensorFlow.js runs on the WASM backend so this worker does not need WebGL,
 * and threads stay off so GitHub Pages does not have to send isolation headers.
 */
import * as tf from '@tensorflow/tfjs-core';
import { loadGraphModel, type GraphModel } from '@tensorflow/tfjs-converter';
import '@tensorflow/tfjs-backend-wasm';
import { setThreadsCount, setWasmPaths } from '@tensorflow/tfjs-backend-wasm';
import { ANNOTATIONS_FPS, MODEL_SAMPLE_RATE } from './constants';
import type { TranscribeRequest, WorkerResponse } from './protocol';

const FFT_HOP = 256;
const AUDIO_N_SAMPLES = MODEL_SAMPLE_RATE * 2 - FFT_HOP;
const N_OVERLAP_OVER_2 = 15;
const OVERLAP_LENGTH_FRAMES = 30 * FFT_HOP;
const HOP_SIZE = AUDIO_N_SAMPLES - OVERLAP_LENGTH_FRAMES;
const FRAME_OUTPUT = 'Identity_1';
const ONSET_OUTPUT = 'Identity_2';

interface WorkerScope {
  onmessage: ((event: MessageEvent<TranscribeRequest>) => void) | null;
  postMessage(message: WorkerResponse, transfer?: Transferable[]): void;
}

const scope = self as unknown as WorkerScope;

let model: GraphModel | null = null;
let wasmReady = false;

scope.onmessage = (event) => {
  const message = event.data;
  if (message.type !== 'transcribe') return;
  void run(message);
};

async function run(message: TranscribeRequest): Promise<void> {
  try {
    if (message.sampleRate !== MODEL_SAMPLE_RATE) {
      throw new Error(`Transcription expected ${MODEL_SAMPLE_RATE} Hz audio.`);
    }
    await ensureModel(message.modelUrl, message.wasmPrefix, (fraction) => {
      post({ type: 'progress', id: message.id, stage: 'model', fraction });
    });
    const output = await infer(message.samples, (fraction) => {
      post({ type: 'progress', id: message.id, stage: 'infer', fraction });
    });
    post(
      {
        type: 'result',
        id: message.id,
        frames: output.frames,
        onsets: output.onsets,
        frameCount: output.frameCount,
        bins: output.bins,
      },
      [output.frames.buffer, output.onsets.buffer],
    );
  } catch (error) {
    const text = error instanceof Error ? error.message : 'Transcription failed.';
    post({ type: 'error', id: message.id, message: text });
  }
}

async function ensureModel(modelUrl: string, wasmPrefix: string, onProgress: (fraction: number) => void): Promise<GraphModel> {
  if (!wasmReady) {
    const prefix = wasmPrefix.endsWith('/') ? wasmPrefix : `${wasmPrefix}/`;
    setWasmPaths(prefix);
    setThreadsCount(1);
    tf.env().set('WASM_HAS_MULTITHREAD_SUPPORT', false);
    const ok = await tf.setBackend('wasm');
    await tf.ready();
    if (!ok || tf.getBackend() !== 'wasm') {
      throw new Error('Could not start the local transcription engine.');
    }
    wasmReady = true;
  }
  if (!model) {
    onProgress(0);
    model = await loadGraphModel(modelUrl, { onProgress });
    onProgress(1);
  }
  return model;
}

async function infer(samples: Float32Array, onProgress: (fraction: number) => void): Promise<{
  frames: Float32Array;
  onsets: Float32Array;
  frameCount: number;
  bins: number;
}> {
  if (!model) throw new Error('The transcription model is not loaded.');
  const frameCount = Math.floor(samples.length * (ANNOTATIONS_FPS / MODEL_SAMPLE_RATE));
  if (frameCount <= 0) {
    onProgress(1);
    return { frames: new Float32Array(), onsets: new Float32Array(), frameCount: 0, bins: 0 };
  }

  const input = tf.tidy(() => {
    const pad = tf.zeros([OVERLAP_LENGTH_FRAMES / 2]) as tf.Tensor1D;
    const audio = tf.tensor1d(samples);
    const wav = tf.concat1d([pad, audio]);
    const framed = tf.signal.frame(wav, AUDIO_N_SAMPLES, HOP_SIZE, true, 0);
    return tf.expandDims(framed, -1);
  });

  try {
    const windows = input.shape[0] ?? 0;
    if (windows <= 0) {
      return { frames: new Float32Array(), onsets: new Float32Array(), frameCount: 0, bins: 0 };
    }
    let frames: Float32Array | null = null;
    let onsets: Float32Array | null = null;
    let bins = 0;
    let written = 0;

    for (let window = 0; window < windows && written < frameCount; window++) {
      onProgress(window / windows);
      const batch = tf.slice(input, window, 1);
      const executed = model.execute(batch, [FRAME_OUTPUT, ONSET_OUTPUT]);
      const tensors = Array.isArray(executed) ? executed : [executed];
      try {
        const frameTensor = unwrap(tensors[0]);
        const onsetTensor = unwrap(tensors[1]);
        try {
          const frameRows = frameTensor.shape[0] ?? 0;
          const frameBins = frameTensor.shape[1] ?? 0;
          if (frameBins <= 0 || (onsetTensor.shape[1] ?? 0) !== frameBins) {
            throw new Error('The transcription model returned an unexpected shape.');
          }
          if (!frames || !onsets) {
            bins = frameBins;
            frames = new Float32Array(frameCount * bins);
            onsets = new Float32Array(frameCount * bins);
          }
          const take = Math.min(frameRows, frameCount - written);
          const frameData = await frameTensor.data();
          const onsetData = await onsetTensor.data();
          frames.set(frameData.subarray(0, take * bins), written * bins);
          onsets.set(onsetData.subarray(0, take * bins), written * bins);
          written += take;
        } finally {
          frameTensor.dispose();
          onsetTensor.dispose();
        }
      } finally {
        batch.dispose();
        for (const tensor of tensors) tensor.dispose();
      }
    }

    onProgress(1);
    return {
      frames: frames ? frames.slice(0, written * bins) : new Float32Array(),
      onsets: onsets ? onsets.slice(0, written * bins) : new Float32Array(),
      frameCount: written,
      bins,
    };
  } finally {
    input.dispose();
  }
}

function unwrap(tensor: tf.Tensor | undefined): tf.Tensor2D {
  if (!tensor || tensor.shape.length !== 3) {
    throw new Error('The transcription model returned an unexpected shape.');
  }
  const time = tensor.shape[1] ?? 0;
  const bins = tensor.shape[2] ?? 0;
  const kept = time - 2 * N_OVERLAP_OVER_2;
  if (kept <= 0 || bins <= 0) throw new Error('The transcription model returned an empty window.');
  return tf.tidy(() => {
    const sliced = tf.slice3d(tensor as tf.Tensor3D, [0, N_OVERLAP_OVER_2, 0], [1, kept, bins]);
    return tf.reshape(sliced, [kept, bins]) as tf.Tensor2D;
  });
}

function post(message: WorkerResponse, transfer?: Transferable[]): void {
  if (transfer) scope.postMessage(message, transfer);
  else scope.postMessage(message);
}
