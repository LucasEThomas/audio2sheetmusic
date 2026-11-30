import { describe, expect, it } from 'vitest';
import type { NoteEvent } from '../src/notation/types';
import { cleanupNotes } from '../src/transcribe/cleanup';

function note(id: string, pitch: number, start: number, duration: number, confidence: number): NoteEvent {
  return { id, pitches: [pitch], start, duration, confidence, velocity: confidence };
}

describe('transcription cleanup', () => {
  it('drops a weak octave and a weak neighbor, and keeps a real double-stop', () => {
    const cleaned = cleanupNotes(
      [
        note('melody', 76, 0, 0.5, 0.9),
        note('octave', 88, 0.02, 0.4, 0.3),
        note('fifth-harmonic', 95, 0.05, 0.4, 0.25),
        note('neighbor', 77, 0.01, 0.45, 0.2),
        note('low', 69, 0, 0.5, 0.85),
        note('third', 72, 1, 0.4, 0.8),
      ],
      { suppressGhosts: false, fiddleRange: false },
    );
    expect(cleaned.map((item) => item.id).sort()).toEqual(['fifth-harmonic', 'low', 'melody', 'neighbor', 'octave', 'third']);

    const dropped = cleanupNotes(
      [
        note('melody', 76, 0, 0.5, 0.9),
        note('octave', 88, 0.02, 0.4, 0.3),
        note('fifth-harmonic', 95, 0.05, 0.4, 0.25),
        note('neighbor', 77, 0.01, 0.45, 0.2),
        note('low', 69, 0, 0.5, 0.85),
        note('third', 72, 1, 0.4, 0.8),
      ],
      { suppressGhosts: true, fiddleRange: false },
    );
    expect(dropped.map((item) => item.id).sort()).toEqual(['low', 'melody', 'third']);
    const smear = cleanupNotes(
      [note('held', 69, 0, 0.3, 0.9), note('smear', 68, 0.28, 0.25, 0.35), note('real', 70, 0.28, 0.25, 0.88)],
      { suppressGhosts: true, fiddleRange: false },
    );
    expect(smear.map((item) => item.id).sort()).toEqual(['held', 'real']);
  });

  it('merges a note that was split by a few dozen milliseconds', () => {
    const cleaned = cleanupNotes(
      [note('a', 74, 0, 0.2, 0.8), note('b', 74, 0.23, 0.2, 0.7)],
      { suppressGhosts: false, fiddleRange: false },
    );
    expect(cleaned).toHaveLength(1);
    expect(cleaned[0].duration).toBeGreaterThan(0.4);
  });

  it('keeps the notes of a trill instead of merging or dropping them', () => {
    const trill = [0, 1, 2, 3, 4, 5].map((index) =>
      note(String(index), index % 2 === 0 ? 78 : 79, index * 0.03, 0.028, 0.8),
    );
    const cleaned = cleanupNotes(trill, { suppressGhosts: true, fiddleRange: true });
    expect(cleaned).toHaveLength(trill.length);
    expect(cleaned.map((item) => item.pitches[0])).toEqual(trill.map((item) => item.pitches[0]));
    expect(cleaned.every((item) => item.duration <= 0.04)).toBe(true);
  });

  it('filters to the open G and above when asked', () => {
    const cleaned = cleanupNotes(
      [note('below', 53, 0, 0.3, 0.9), note('g', 55, 0.4, 0.3, 0.9), note('a', 69, 0.8, 0.3, 0.9)],
      { suppressGhosts: false, fiddleRange: true },
    );
    expect(cleaned.map((item) => item.pitches[0])).toEqual([55, 69]);
  });
});
