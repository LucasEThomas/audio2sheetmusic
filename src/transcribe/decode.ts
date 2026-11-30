import { noteFramesToTime, outputToNotesPoly } from '@spotify/basic-pitch/esm/toMidi.js';
import type { NoteEvent } from '../notation/types';
import { FIDDLE_RANGE } from '../spectrogram/scale';
import { ANNOTATIONS_FPS, type DecodeOptions, type ModelMatrices } from './constants';
import { nextNoteId } from './edit';
import { mergeSamePitch } from './score';

const MIN_OUTPUT_SECONDS = 0.018;

/**
 * Turns Basic Pitch's frame and onset matrices into the app's note list.
 * Each pitch is its own event so the spectrogram can edit them one box at a time.
 * The caller's matrices are left untouched; the decoder is free to rewrite its copies.
 */
export function modelOutputToNotes(output: ModelMatrices, options: DecodeOptions): NoteEvent[] {
  if (output.frameCount <= 0 || output.bins <= 0) return [];
  const frames = unflatten(output.frames, output.frameCount, output.bins);
  const onsets = unflatten(output.onsets, output.frameCount, output.bins);
  const minFrames = Math.max(1, Math.round((options.minNoteLengthMs / 1000) * ANNOTATIONS_FPS));
  const timed = noteFramesToTime(
    outputToNotesPoly(
      frames,
      onsets,
      options.onsetThreshold,
      options.frameThreshold,
      minFrames,
      options.inferOnsets !== false,
      null,
      null,
      options.melodiaTrick !== false,
    ),
  );

  const notes: NoteEvent[] = [];
  for (const event of timed) {
    if (!Number.isFinite(event.pitchMidi) || !Number.isFinite(event.amplitude)) continue;
    const pitch = Math.round(event.pitchMidi);
    if (pitch < FIDDLE_RANGE.minMidi || pitch > FIDDLE_RANGE.maxMidi) continue;
    let start = event.startTimeSeconds;
    let duration = event.durationSeconds;
    if (start < 0) {
      duration += start;
      start = 0;
    }
    if (!(duration > MIN_OUTPUT_SECONDS)) continue;
    const confidence = clamp01(event.amplitude);
    notes.push({
      id: nextNoteId(),
      pitches: [pitch],
      start: roundSec(start),
      duration: roundSec(duration),
      confidence,
      velocity: confidence,
    });
  }

  return mergeSamePitch(notes).sort((a, b) => a.start - b.start || a.pitches[0] - b.pitches[0]);
}

function unflatten(data: Float32Array, rows: number, cols: number): number[][] {
  const out: number[][] = new Array(rows);
  for (let row = 0; row < rows; row++) {
    const line = new Array<number>(cols);
    const offset = row * cols;
    for (let col = 0; col < cols; col++) line[col] = data[offset + col] ?? 0;
    out[row] = line;
  }
  return out;
}

function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(1, Math.max(0, value));
}

function roundSec(value: number): number {
  return Math.round(value * 1000) / 1000;
}
