import { describe, expect, it } from 'vitest';
import { buildVoices } from '../src/notation/quantize';
import { midiToNoteName } from '../src/notation/pitch';
import { noteAnnotations } from '../src/notation/staff';
import type { NoteEvent, Score } from '../src/notation/types';

describe('staff note names', () => {
  it('uses scientific pitch', () => {
    expect(midiToNoteName(60)).toBe('C4');
    expect(midiToNoteName(59)).toBe('B3');
    expect(midiToNoteName(78)).toBe('F#5');
    expect(noteAnnotations([60, 78], 0)).toEqual([
      { text: 'C4', above: false },
      { text: 'F#5', above: false },
    ]);
    expect(noteAnnotations([62], 1)).toEqual([{ text: 'D4', above: true }]);
  });

  it('follows an edited pitch', () => {
    const note: NoteEvent = { id: 'n', pitches: [78], start: 0, duration: 1 };
    expect(labels(note)).toEqual(['F#5']);
    expect(labels({ ...note, pitches: [59] })).toEqual(['B3']);
  });
});

function labels(note: NoteEvent): string[] {
  const score: Score = {
    notes: [note],
    bpm: 120,
    timeSignature: { beats: 4, beatValue: 4 },
    keySignature: 'D',
  };
  return buildVoices(score)
    .flat(2)
    .filter((slot) => slot.kind === 'note')
    .flatMap((slot) => noteAnnotations(slot.pitches, 0).map((label) => label.text));
}
