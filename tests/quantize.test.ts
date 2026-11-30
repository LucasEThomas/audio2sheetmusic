import { describe, expect, it } from 'vitest';
import { SAMPLE_MELODY } from '../src/audio/sampleMelody';
import { demoScore } from '../src/notation/demo';
import { buildMeasures, buildVoices, durationToken, unitsPerBar } from '../src/notation/quantize';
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
    expect(measures[0].every((slot) => slot.kind === 'note' && slot.units === 48)).toBe(true);
    expect(measures[0].reduce((sum, slot) => sum + slot.units, 0)).toBe(192);
  });

  it('keeps a double-stop as one chord', () => {
    const measures = buildMeasures(
      score({
        notes: [{ id: 'chord', pitches: [74, 69], start: 0, duration: 1 }],
      }),
    );
    expect(measures[0][0]).toMatchObject({ kind: 'note', pitches: [69, 74], units: 48 });
  });

  it('inserts a rest for a gap and ties a note across a barline', () => {
    const measures = buildMeasures(
      score({
        notes: [{ id: 'late', pitches: [67], start: 3.5, duration: 2 }],
      }),
    );
    const perBar = unitsPerBar({ beats: 4, beatValue: 4 });
    for (const measure of measures) {
      expect(measure.reduce((sum, slot) => sum + slot.units, 0)).toBe(perBar);
    }
    expect(measures[0][0].kind).toBe('rest');
    const tied = measures.flat().filter((slot) => slot.tieToNext);
    expect(tied.length).toBeGreaterThan(0);
    expect(tied[0].kind).toBe('note');
  });

  it('renders the demo phrase as complete measures with chords', () => {
    const measures = buildMeasures(demoScore);
    expect(measures.length).toBeGreaterThan(1);
    const perBar = unitsPerBar(demoScore.timeSignature);
    for (const measure of measures) {
      expect(measure.reduce((sum, slot) => sum + slot.units, 0)).toBe(perBar);
    }
    const chords = measures.flat().filter((slot) => slot.pitches.length > 1);
    expect(chords.length).toBeGreaterThanOrEqual(4);
  });

  it('quantizes the synthesized sample melody', () => {
    for (const bpm of [72, 96, 120, 144, 180]) {
      expect(() =>
        buildVoices(
          score({
            bpm,
            notes: SAMPLE_MELODY.map((note, index) => ({
              id: String(index),
              pitches: [note.midi],
              start: note.start,
              duration: note.duration,
            })),
          }),
        ),
      ).not.toThrow();
    }
  });

  it('keeps a 30 ms note as a 64th instead of stretching it to a 16th', () => {
    const measures = buildMeasures(
      score({
        bpm: 120,
        notes: [{ id: 'ornament', pitches: [78], start: 0.1, duration: 0.03 }],
      }),
    );
    const ornament = measures.flat().find((slot) => slot.kind === 'note');
    expect(ornament?.units).toBe(3);
    expect(durationToken(ornament?.units ?? 0, false)).toBe('64');
    expect(durationToken(6, false)).toBe('32');
  });

  it('groups three even attacks on a triplet grid', () => {
    const measures = buildMeasures(
      score({
        bpm: 60,
        notes: [
          { id: 'a', pitches: [72], start: 0, duration: 1 / 3 },
          { id: 'b', pitches: [74], start: 1 / 3, duration: 1 / 3 },
          { id: 'c', pitches: [76], start: 2 / 3, duration: 1 / 3 },
        ],
      }),
    );
    const notes = measures.flat().filter((slot) => slot.kind === 'note');
    expect(notes.map((slot) => slot.units)).toEqual([16, 16, 16]);
    expect(notes.map((slot) => slot.tuplet?.place)).toEqual(['start', 'middle', 'stop']);
    expect(notes.every((slot) => slot.tuplet?.actual === 3 && slot.tuplet.normal === 2)).toBe(true);
  });
});
