import type { NoteEvent, Score } from './types';

/**
 * A short D-major fiddle phrase, including double-stops.
 * It is not a transcription of the sample recording.
 * Times are seconds at the score tempo so playback can highlight them.
 */
export const demoScore: Score = {
  bpm: 120,
  timeSignature: { beats: 4, beatValue: 4 },
  keySignature: 'D',
  notes: [
    note('d1', [74], 0, 0.25),
    note('d2', [76], 0.25, 0.25),
    note('d3', [78], 0.5, 0.25),
    note('d4', [79], 0.75, 0.25),
    note('d5', [81], 1, 0.5),
    note('d6', [78], 1.5, 0.25),
    note('d7', [81], 1.75, 0.25),
    note('d8', [74, 81], 2, 0.5),
    note('d9', [78, 81], 2.5, 0.5),
    note('d10', [76, 79], 3, 0.5),
    note('d11', [74, 78], 3.5, 0.5),
    note('d12', [81], 4, 0.25),
    note('d13', [78], 4.25, 0.25),
    note('d14', [74], 4.5, 0.25),
    note('d15', [76], 4.75, 0.25),
    note('d16', [78], 5, 1),
    note('d17', [69], 6, 0.5),
    note('d18', [74], 6.5, 0.25),
    note('d19', [78], 6.75, 0.25),
    note('d20', [81], 7, 0.5),
    note('d21', [74, 81], 7.5, 0.5),
  ],
};

function note(id: string, pitches: number[], start: number, duration: number): NoteEvent {
  return { id, pitches, start, duration };
}
