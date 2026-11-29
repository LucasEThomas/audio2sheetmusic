import { describe, expect, it } from 'vitest';
import { ANNOTATIONS_FPS, type ModelMatrices } from '../src/transcribe/constants';
import { modelOutputToNotes } from '../src/transcribe/decode';

const BINS = 88;
const A4 = 69 - 21;
const E5 = 76 - 21;

function matrices(frames: number[][], onsets: number[][]): ModelMatrices {
  const frameCount = frames.length;
  const flatFrames = new Float32Array(frameCount * BINS);
  const flatOnsets = new Float32Array(frameCount * BINS);
  for (let row = 0; row < frameCount; row++) {
    for (let col = 0; col < BINS; col++) {
      flatFrames[row * BINS + col] = frames[row][col] ?? 0;
      flatOnsets[row * BINS + col] = onsets[row][col] ?? 0;
    }
  }
  return { frames: flatFrames, onsets: flatOnsets, frameCount, bins: BINS };
}

function blank(rows: number): number[][] {
  return Array.from({ length: rows }, () => new Array<number>(BINS).fill(0));
}

/** A sustained note with one onset peak. Duration is about 20 frames, roughly 0.23 s. */
function plant(frames: number[][], onsets: number[][], bin: number, start: number, onset: number): void {
  onsets[start][bin] = onset;
  for (let row = start; row < start + 20; row++) frames[row][bin] = 0.85;
}

describe('model output to note list', () => {
  it('keeps a double-stop as two pitches instead of one melody note', () => {
    const frames = blank(80);
    const onsets = blank(80);
    plant(frames, onsets, A4, 8, 0.95);
    plant(frames, onsets, E5, 8, 0.9);
    const notes = modelOutputToNotes(matrices(frames, onsets), {
      onsetThreshold: 0.5,
      frameThreshold: 0.3,
      minNoteLengthMs: 50,
    });
    expect(notes.map((note) => note.pitches)).toEqual([[69], [76]]);
    for (const note of notes) {
      expect(note.duration).toBeGreaterThan(0.15);
      expect(note.duration).toBeLessThan(0.45);
      expect(note.start).toBeGreaterThanOrEqual(0);
      expect(note.confidence).toBeGreaterThan(0.5);
      expect(note.velocity).toBe(note.confidence);
    }
    const gap = Math.abs(notes[0].start - notes[1].start);
    expect(gap).toBeLessThan(0.03);
  });

  it('drops a weak onset when sustained-energy filling is off, and keeps it when the threshold drops', () => {
    const frames = blank(90);
    const onsets = blank(90);
    plant(frames, onsets, A4, 8, 0.95);
    plant(frames, onsets, E5, 40, 0.2);
    const strict = modelOutputToNotes(matrices(frames, onsets), {
      onsetThreshold: 0.5,
      frameThreshold: 0.3,
      minNoteLengthMs: 50,
      melodiaTrick: false,
      inferOnsets: false,
    });
    expect(strict.map((note) => note.pitches[0])).toEqual([69]);
    const loose = modelOutputToNotes(matrices(frames, onsets), {
      onsetThreshold: 0.1,
      frameThreshold: 0.3,
      minNoteLengthMs: 50,
      melodiaTrick: false,
      inferOnsets: false,
    });
    expect(loose.map((note) => note.pitches[0]).sort((a, b) => a - b)).toEqual([69, 76]);
  });

  it('drops notes shorter than the minimum length and notes under the frame threshold', () => {
    const frames = blank(80);
    const onsets = blank(80);
    plant(frames, onsets, A4, 8, 0.95);
    const tooShort = modelOutputToNotes(matrices(frames, onsets), {
      onsetThreshold: 0.5,
      frameThreshold: 0.3,
      minNoteLengthMs: 400,
    });
    expect(tooShort).toEqual([]);
    const tooQuiet = modelOutputToNotes(matrices(frames, onsets), {
      onsetThreshold: 0.5,
      frameThreshold: 0.95,
      minNoteLengthMs: 50,
      melodiaTrick: false,
    });
    expect(tooQuiet).toEqual([]);
  });

  it('does not rewrite the cached matrices, so a slider can decode them again', () => {
    const frames = blank(80);
    const onsets = blank(80);
    plant(frames, onsets, A4, 8, 0.95);
    const output = matrices(frames, onsets);
    const before = output.frames.slice();
    const options = { onsetThreshold: 0.5, frameThreshold: 0.3, minNoteLengthMs: 50 };
    const first = modelOutputToNotes(output, options);
    const second = modelOutputToNotes(output, options);
    expect(output.frames).toEqual(before);
    expect(second.map((note) => [note.pitches[0], note.start, note.duration])).toEqual(
      first.map((note) => [note.pitches[0], note.start, note.duration]),
    );
    expect(ANNOTATIONS_FPS).toBe(86);
  });
});
