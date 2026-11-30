import { synthesizeBowed, type BowedNote, type SynthBuffer } from './synth';

/**
 * An original phrase written for this page. `synthesizeSampleMelody` renders
 * it in the browser. It is not a recording, and it is not taken from a
 * published performance.
 */
export const SAMPLE_MELODY: readonly BowedNote[] = [
  { midi: 74, start: 0.12, duration: 0.34 },
  { midi: 76, start: 0.48, duration: 0.22 },
  { midi: 78, start: 0.72, duration: 0.22 },
  { midi: 81, start: 0.96, duration: 0.3 },
  { midi: 78, start: 1.3, duration: 0.2 },
  { midi: 76, start: 1.52, duration: 0.2 },
  { midi: 74, start: 1.74, duration: 0.42 },
  { midi: 69, start: 1.74, duration: 0.42, gain: 0.82 },
  { midi: 73, start: 2.24, duration: 0.24 },
  { midi: 74, start: 2.5, duration: 0.22 },
  { midi: 76, start: 2.74, duration: 0.46 },
  { midi: 71, start: 2.74, duration: 0.46, gain: 0.82 },
  { midi: 74, start: 3.28, duration: 0.62 },
  { midi: 69, start: 3.28, duration: 0.62, gain: 0.75 },
];

export function synthesizeSampleMelody(sampleRate = 44100): SynthBuffer {
  return synthesizeBowed(SAMPLE_MELODY, sampleRate);
}
