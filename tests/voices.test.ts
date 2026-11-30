import { describe, expect, it } from 'vitest';
import { demoScore } from '../src/notation/demo';
import { buildMeasures, buildVoices, unitsPerBar } from '../src/notation/quantize';
import type { NoteEvent, Score } from '../src/notation/types';

function score(partial: Partial<Score> & Pick<Score, 'notes'>): Score {
  return {
    bpm: 60,
    timeSignature: { beats: 4, beatValue: 4 },
    keySignature: 'C',
    ...partial,
  };
}

function note(id: string, pitch: number, start: number, duration: number, confidence = 0.8): NoteEvent {
  return { id, pitches: [pitch], start, duration, confidence, velocity: confidence };
}

function filled(measures: ReturnType<typeof buildVoices>): void {
  for (const voices of measures) {
    for (const slots of voices) {
      expect(slots.reduce((sum, slot) => sum + slot.units, 0)).toBe(unitsPerBar({ beats: 4, beatValue: 4 }));
    }
  }
}

describe('two-voice notation', () => {
  it('writes a double-stop as a chord in one voice', () => {
    const measures = buildVoices(
      score({
        notes: [note('low', 69, 0, 1), note('high', 76, 0.02, 0.96)],
      }),
    );
    expect(measures[0]).toHaveLength(1);
    expect(measures[0][0][0]).toMatchObject({ kind: 'note', pitches: [69, 76] });
  });

  it('keeps a drone under a moving melody as a second voice', () => {
    const measures = buildVoices(
      score({
        notes: [
          note('drone', 62, 0, 4),
          note('m1', 74, 0, 1),
          note('m2', 76, 1, 1),
          note('m3', 77, 2, 1),
          note('m4', 74, 3, 1),
        ],
      }),
    );
    expect(measures).toHaveLength(1);
    expect(measures[0]).toHaveLength(2);
    const upper = measures[0][0].filter((slot) => slot.kind === 'note');
    const lower = measures[0][1].filter((slot) => slot.kind === 'note');
    expect(upper.map((slot) => slot.pitches[0])).toEqual([74, 76, 77, 74]);
    expect(lower.map((slot) => slot.pitches[0])).toEqual([62]);
    expect(lower[0].units).toBe(192);
    filled(measures);
  });

  it('ties a drone across a barline and fills 3/4 and 6/8', () => {
    const tied = buildVoices(
      score({
        notes: [note('drone', 62, 0, 6), note('melody', 74, 0.5, 1)],
      }),
    );
    expect(tied.length).toBeGreaterThan(1);
    const droneSlots = tied.flatMap((measure) => measure[1].filter((slot) => slot.kind === 'note'));
    expect(droneSlots.some((slot) => slot.tieToNext)).toBe(true);
    expect(droneSlots.every((slot) => slot.pitches[0] === 62)).toBe(true);

    const three = buildVoices(
      score({
        timeSignature: { beats: 3, beatValue: 4 },
        notes: [note('a', 72, 0, 3)],
      }),
    );
    expect(three[0][0].reduce((sum, slot) => sum + slot.units, 0)).toBe(unitsPerBar({ beats: 3, beatValue: 4 }));

    const six = buildVoices(
      score({
        timeSignature: { beats: 6, beatValue: 8 },
        notes: [note('a', 72, 0, 1.5), note('b', 74, 1.5, 1.5)],
      }),
    );
    expect(six[0][0].reduce((sum, slot) => sum + slot.units, 0)).toBe(unitsPerBar({ beats: 6, beatValue: 8 }));
    expect(six[0][0].filter((slot) => slot.kind === 'note').map((slot) => slot.units)).toEqual([72, 72]);
  });

  it('does not split the demo phrase into a second voice', () => {
    const voiced = buildVoices(demoScore);
    const single = buildMeasures(demoScore);
    expect(voiced.every((measure) => measure.length === 1)).toBe(true);
    expect(voiced.map((measure) => measure[0])).toEqual(single);
  });
});
