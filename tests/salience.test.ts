import { describe, expect, it } from 'vitest';
import type { NoteEvent } from '../src/notation/types';
import { cleanupNotes } from '../src/transcribe/cleanup';

function note(id: string, pitch: number, start: number, duration: number, confidence: number): NoteEvent {
  return { id, pitches: [pitch], start, duration, confidence, velocity: confidence };
}

const on = { suppressGhosts: true, fiddleRange: false };

describe('musical voices', () => {
  it('drops a weak octave below a melody note and keeps a similar-strength octave double-stop', () => {
    const weak = cleanupNotes(
      [note('high', 76, 0, 0.5, 0.9), note('low', 64, 0.01, 0.48, 0.4)],
      on,
    );
    expect(weak.map((item) => item.id)).toEqual(['high']);

    const real = cleanupNotes(
      [note('low', 64, 0, 0.5, 0.86), note('high', 76, 0.02, 0.48, 0.84)],
      on,
    );
    expect(real.map((item) => item.id).sort()).toEqual(['high', 'low']);
  });

  it('drops a held lower partial under a moving line', () => {
    const cleaned = cleanupNotes(
      [
        note('a', 74, 2.66, 0.2, 0.7),
        note('b', 73, 2.9, 0.2, 0.72),
        note('c', 71, 3.15, 0.22, 0.75),
        note('d', 76, 3.4, 0.2, 0.8),
        note('e4', 64, 2.54, 1.09, 0.9),
      ],
      on,
    );
    expect(cleaned.map((item) => item.id)).not.toContain('e4');
    expect(cleaned.map((item) => item.id).sort()).toEqual(['a', 'b', 'c', 'd']);
  });

  it('keeps a long drone, including a melody note an octave above it', () => {
    const cleaned = cleanupNotes(
      [
        note('drone', 62, 0, 4, 0.9),
        note('fifth', 69, 0.2, 0.7, 0.8),
        note('sixth', 71, 1.1, 0.7, 0.8),
        note('octave', 74, 2.0, 0.6, 0.55),
        note('ninth', 76, 2.9, 0.7, 0.82),
      ],
      on,
    );
    expect(cleaned.map((item) => item.id).sort()).toEqual(['drone', 'fifth', 'ninth', 'octave', 'sixth']);
  });

  it('drops a reverb tail and a weak sympathetic open string', () => {
    const tail = cleanupNotes(
      [note('note', 76, 0, 0.6, 0.9), note('tail', 76, 0.66, 0.18, 0.3)],
      on,
    );
    expect(tail.map((item) => item.id)).toEqual(['note']);

    const sympathy = cleanupNotes(
      [note('melody', 74, 0.2, 0.45, 0.86), note('open-g', 55, 0.22, 0.3, 0.32)],
      on,
    );
    expect(sympathy.map((item) => item.id)).toEqual(['melody']);
  });

  it('keeps both notes of a legato line and trims the overlap', () => {
    const cleaned = cleanupNotes(
      [note('a', 71, 0, 0.45, 0.8), note('b', 74, 0.32, 0.4, 0.82)],
      on,
    );
    expect(cleaned.map((item) => item.id)).toEqual(['a', 'b']);
    const first = cleaned[0];
    const second = cleaned[1];
    expect(first && second && first.start + first.duration).toBeLessThanOrEqual((second?.start ?? 0) + 0.02);
  });

  it('does not remove a lower partial when ghost suppression is off', () => {
    const cleaned = cleanupNotes(
      [note('high', 76, 0, 0.5, 0.9), note('low', 64, 0.01, 0.48, 0.4)],
      { suppressGhosts: false, fiddleRange: false },
    );
    expect(cleaned.map((item) => item.id).sort()).toEqual(['high', 'low']);
  });
});
