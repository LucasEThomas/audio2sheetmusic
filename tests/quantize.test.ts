import { describe, expect, it } from 'vitest';
import { demoScore } from '../src/notation/demo';
import { buildMeasures, sixteenthsPerBar } from '../src/notation/quantize';
import type { Score } from '../src/notation/types';

function score(partial: Partial<Score> & Pick<Score, 'notes'>): Score {
  return {
    bpm: 60,
    timeSignature: { beats: 4, beatValue: 4 },
    keySignature: 'C',
    ...partial,
  };
}

describe('note list quantization', () => {
  it('fills a 4/4 bar with four quarters and no rests', () => {
    const measures = buildMeasures(
      score({
        notes: [
          { id: 'a', pitches: [60], start: 0, duration: 1 },
          { id: 'b', pitches: [62], start: 1, duration: 1 },
          { id: 'c', pitches: [64], start: 2, duration: 1 },
          { id: 'd', pitches: [65], start: 3, duration: 1 },
        ],
      }),
    );
    expect(measures).toHaveLength(1);
    expect(measures[0].every((slot) => slot.kind === 'note' && slot.sixteenths === 4)).toBe(true);
    expect(measures[0].reduce((sum, slot) => sum + slot.sixteenths, 0)).toBe(16);
  });

  it('keeps a double-stop as one chord', () => {
    const measures = buildMeasures(
      score({
        notes: [{ id: 'chord', pitches: [74, 69], start: 0, duration: 1 }],
      }),
    );
    expect(measures[0][0]).toMatchObject({ kind: 'note', pitches: [69, 74], sixteenths: 4 });
  });

  it('inserts a rest for a gap and ties a note across a barline', () => {
    const measures = buildMeasures(
      score({
        notes: [{ id: 'late', pitches: [67], start: 3.5, duration: 2 }],
      }),
    );
    const perBar = sixteenthsPerBar({ beats: 4, beatValue: 4 });
    for (const measure of measures) {
      expect(measure.reduce((sum, slot) => sum + slot.sixteenths, 0)).toBe(perBar);
    }
    expect(measures[0][0].kind).toBe('rest');
    const tied = measures.flat().filter((slot) => slot.tieToNext);
    expect(tied.length).toBeGreaterThan(0);
    expect(tied[0].kind).toBe('note');
  });

  it('renders the demo phrase as complete measures with chords', () => {
    const measures = buildMeasures(demoScore);
    expect(measures.length).toBeGreaterThan(1);
    const perBar = sixteenthsPerBar(demoScore.timeSignature);
    for (const measure of measures) {
      expect(measure.reduce((sum, slot) => sum + slot.sixteenths, 0)).toBe(perBar);
    }
    const chords = measures.flat().filter((slot) => slot.pitches.length > 1);
    expect(chords.length).toBeGreaterThanOrEqual(4);
  });
});
