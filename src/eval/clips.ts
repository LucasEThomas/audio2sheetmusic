import type { BowedNote } from '../audio/synth';
import type { NotePoint } from './metrics';

/** A single bowed line. The reference is the notes that were synthesized. */
export const MELODY_CLIP: readonly BowedNote[] = [
  { midi: 74, start: 0.3, duration: 0.42 },
  { midi: 76, start: 0.85, duration: 0.42 },
  { midi: 78, start: 1.4, duration: 0.4 },
  { midi: 76, start: 1.95, duration: 0.4 },
  { midi: 74, start: 2.5, duration: 0.48 },
  { midi: 71, start: 3.1, duration: 0.5 },
];

/**
 * The same kind of line over a D4 drone. One melody note (D5) is an octave
 * above the drone, which is the case the cleanup must not treat as a ghost.
 */
export const DRONE_CLIP: readonly BowedNote[] = [
  { midi: 62, start: 0.15, duration: 3.7, gain: 0.72 },
  { midi: 69, start: 0.45, duration: 0.42, gain: 0.95 },
  { midi: 71, start: 1.05, duration: 0.42, gain: 0.95 },
  { midi: 76, start: 1.65, duration: 0.42, gain: 0.95 },
  { midi: 74, start: 2.25, duration: 0.42, gain: 0.95 },
  { midi: 72, start: 2.85, duration: 0.5, gain: 0.95 },
];

/** Three double-stops: fifth, minor sixth, fifth. Equal strength, sawtooth-like timbre. */
export const DOUBLE_STOP_CLIP: readonly BowedNote[] = [
  { midi: 69, start: 0.25, duration: 0.55, gain: 0.85 },
  { midi: 76, start: 0.25, duration: 0.55, gain: 0.85 },
  { midi: 71, start: 1.1, duration: 0.55, gain: 0.85 },
  { midi: 79, start: 1.1, duration: 0.55, gain: 0.85 },
  { midi: 67, start: 1.95, duration: 0.6, gain: 0.85 },
  { midi: 74, start: 1.95, duration: 0.6, gain: 0.85 },
];

/**
 * Alternating ornaments and a short run. Each note is 35–45 ms, with a fast
 * attack so the tone is already speaking inside that window. The reference
 * is these notes; nothing here is taken from a recording.
 */
export const TRILL_CLIP: readonly BowedNote[] = [
  ...ornament(78, 79, 0.18, 8, 0.035),
  ...ornament(74, 76, 0.52, 6, 0.04),
  ...[74, 76, 78, 79, 81, 83, 81, 79].map((midi, index) => ({
    midi,
    start: roundSec(0.86 + index * 0.045),
    duration: 0.04,
    attack: 0.006,
    gain: 0.95,
  })),
];

function ornament(low: number, high: number, start: number, count: number, duration: number): BowedNote[] {
  const notes: BowedNote[] = [];
  for (let index = 0; index < count; index++) {
    notes.push({
      midi: index % 2 === 0 ? low : high,
      start: roundSec(start + index * duration),
      duration,
      attack: 0.006,
      gain: 0.95,
    });
  }
  return notes;
}

function roundSec(value: number): number {
  return Math.round(value * 1000) / 1000;
}

export function toReference(notes: readonly BowedNote[]): NotePoint[] {
  return notes.map((note) => ({ pitch: note.midi, start: note.start, duration: note.duration }));
}
