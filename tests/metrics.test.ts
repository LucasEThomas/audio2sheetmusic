import { describe, expect, it } from 'vitest';
import { synthesizeBowed } from '../src/audio/synth';
import { DOUBLE_STOP_CLIP, DRONE_CLIP, MELODY_CLIP } from '../src/eval/clips';
import { FIDDLE_REFERENCE } from '../src/eval/fiddleReference';
import { scoreTranscription } from '../src/eval/metrics';

describe('transcription metrics', () => {
  it('scores exact pitch and onset, closest match first', () => {
    const reference = [
      { pitch: 69, start: 0, duration: 0.4 },
      { pitch: 71, start: 0.5, duration: 0.4 },
    ];
    const hypothesis = [
      { pitch: 69, start: 0.04, duration: 0.3 },
      { pitch: 69, start: 0.9, duration: 0.3 },
      { pitch: 74, start: 0.5, duration: 0.4 },
    ];
    const score = scoreTranscription(reference, hypothesis, 0.1);
    expect(score.matches).toBe(1);
    expect(score.precision).toBeCloseTo(1 / 3);
    expect(score.recall).toBeCloseTo(0.5);
    expect(score.f1).toBeCloseTo((2 * (1 / 3) * 0.5) / (1 / 3 + 0.5));

    const loose = scoreTranscription(reference, hypothesis, 0.05);
    expect(loose.matches).toBe(1);
    const missed = scoreTranscription(reference, [{ pitch: 69, start: 0.2, duration: 0.4 }], 0.1);
    expect(missed.matches).toBe(0);
  });

  it('treats an empty hypothesis against an empty reference as perfect', () => {
    const score = scoreTranscription([], [], 0.1);
    expect(score.precision).toBe(1);
    expect(score.recall).toBe(1);
  });
});

describe('evaluation fixtures', () => {
  it('keeps the fiddle reference to a single non-overlapping line', () => {
    const notes = [...FIDDLE_REFERENCE].sort((a, b) => a.start - b.start);
    expect(notes.length).toBeGreaterThan(15);
    for (let index = 1; index < notes.length; index++) {
      const previous = notes[index - 1];
      const current = notes[index];
      expect(previous && current && current.start).toBeGreaterThanOrEqual((previous?.start ?? 0) + (previous?.duration ?? 0) - 0.02);
    }
  });

  it('synthesizes bowed clips with audible energy, including simultaneous notes', () => {
    for (const clip of [MELODY_CLIP, DRONE_CLIP, DOUBLE_STOP_CLIP]) {
      const tone = synthesizeBowed(clip);
      expect(tone.sampleRate).toBe(22050);
      expect(tone.samples.length).toBeGreaterThan(22050);
      let energy = 0;
      for (const sample of tone.samples) energy += sample * sample;
      expect(energy).toBeGreaterThan(50);
    }
    const pair = DOUBLE_STOP_CLIP.filter((note) => note.start === 0.25);
    expect(pair).toHaveLength(2);
    expect(new Set(pair.map((note) => note.midi)).size).toBe(2);
  });
});
