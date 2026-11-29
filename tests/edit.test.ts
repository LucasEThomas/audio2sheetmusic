import { describe, expect, it } from 'vitest';
import type { NoteEvent } from '../src/notation/types';
import { buildMeasures } from '../src/notation/quantize';
import {
  addNote,
  deleteNote,
  EditHistory,
  MIN_NOTE_SECONDS,
  moveNote,
  nudgeNote,
  nudgeNoteLength,
  resizeNoteEnd,
  resizeNoteStart,
} from '../src/transcribe/edit';
import { estimateBpm, estimateKey, prepareForStaff } from '../src/transcribe/score';

function note(id: string, pitch: number, start: number, duration: number): NoteEvent {
  return { id, pitches: [pitch], start, duration, confidence: 0.8, velocity: 0.8 };
}

describe('spectrogram editing', () => {
  const clip = [note('a', 69, 0.2, 0.4), note('b', 74, 1, 0.5)];

  it('moves a note in time and snaps the pitch to a semitone inside the fiddle range', () => {
    const moved = moveNote(clip, 'a', 0.55, 69.6, 9);
    expect(moved[0]).toMatchObject({ id: 'a', pitches: [70], start: 0.55, duration: 0.4 });
    expect(clip[0].pitches).toEqual([69]);
    const low = moveNote(clip, 'a', -1, 20, 9);
    expect(low[0].start).toBe(0);
    expect(low[0].pitches).toEqual([53]);
    const late = moveNote(clip, 'a', 20, 69, 9);
    expect(late[0].start).toBeCloseTo(8.6, 5);
  });

  it('resizes either edge without shrinking past the minimum', () => {
    const start = resizeNoteStart(clip, 'a', 0.5);
    expect(start[0].start).toBeCloseTo(0.5, 5);
    expect(start[0].start + start[0].duration).toBeCloseTo(0.6, 5);
    const crushed = resizeNoteStart(clip, 'a', 10);
    expect(crushed[0].duration).toBeCloseTo(MIN_NOTE_SECONDS, 5);
    const end = resizeNoteEnd(clip, 'b', 2.2, 9);
    expect(end[1]).toMatchObject({ start: 1, duration: 1.2 });
    const pastClip = resizeNoteEnd(clip, 'b', 20, 3);
    expect(pastClip[1].start + pastClip[1].duration).toBeCloseTo(3, 5);
  });

  it('deletes, adds, and nudges', () => {
    expect(deleteNote(clip, 'a').map((item) => item.id)).toEqual(['b']);
    const added = addNote(clip, { start: 0.1, duration: 0.2, pitch: 76.2, id: 'c' }, 9);
    expect(added.id).toBe('c');
    expect(added.notes.map((item) => item.id)).toEqual(['c', 'a', 'b']);
    expect(added.notes[0].pitches).toEqual([76]);
    const nudged = nudgeNote(clip, 'b', -2, 0.25, 9);
    expect(nudged[1]).toMatchObject({ pitches: [72], start: 1.25 });
    const longer = nudgeNoteLength(clip, 'b', -0.2, 9);
    expect(longer[1].duration).toBeCloseTo(0.3, 5);
  });

  it('undoes and redoes a stack of edits', () => {
    const history = new EditHistory(clip);
    history.commit(moveNote(clip, 'a', 0.3, 71, 9));
    history.commit(deleteNote(history.current, 'b'));
    expect(history.canUndo).toBe(true);
    expect(history.undo().map((item) => item.id)).toEqual(['a', 'b']);
    expect(history.undo()[0].pitches).toEqual([69]);
    expect(history.canUndo).toBe(false);
    expect(history.redo()[0].pitches).toEqual([71]);
    expect(history.redo()).toHaveLength(1);
    history.commit(history.current);
    expect(history.canUndo).toBe(true);
    expect(history.canRedo).toBe(false);
  });
});

describe('staff projection, tempo, and key', () => {
  it('writes a jittered double-stop as one chord and leaves a melody line alone', () => {
    const chord = prepareForStaff([
      note('low', 69, 0, 0.5),
      note('high', 76, 0.04, 0.46),
    ]);
    expect(chord).toHaveLength(1);
    expect(chord[0].pitches).toEqual([69, 76]);
    const measures = buildMeasures({
      notes: chord,
      bpm: 200,
      timeSignature: { beats: 4, beatValue: 4 },
      keySignature: 'D',
    });
    expect(measures[0][0].pitches).toEqual([69, 76]);

    const melody = prepareForStaff([
      note('a', 69, 0, 0.4),
      note('b', 71, 0.4, 0.4),
    ]);
    expect(melody).toHaveLength(2);
    expect(melody[0].pitches).toEqual([69]);
  });

  it('merges a re-bow of the same pitch and does not turn a grace note into a chord', () => {
    const joined = prepareForStaff([
      note('a', 69, 0, 0.4),
      note('b', 69, 0.41, 0.3),
    ]);
    expect(joined).toHaveLength(1);
    expect(joined[0].pitches).toEqual([69]);
    expect(joined[0].duration).toBeGreaterThan(0.6);
    const grace = prepareForStaff([
      note('long', 69, 0, 0.8),
      note('short', 74, 0.03, 0.1),
    ]);
    expect(grace).toHaveLength(2);
  });

  it('estimates tempo from evenly spaced onsets and a key from a D major triad', () => {
    const quarters = [0, 0.5, 1, 1.5, 2].map((start, index) => note(`q${index}`, 74, start, 0.4));
    expect(estimateBpm(quarters)).toBe(120);
    const faster = [0, 0.4, 0.8, 1.2, 1.6].map((start, index) => note(`f${index}`, 74, start, 0.3));
    expect(estimateBpm(faster)).toBe(150);
    const eighths = [0, 0.25, 0.5, 0.75, 1].map((start, index) => note(`e${index}`, 74, start, 0.2));
    expect(estimateBpm(eighths)).toBe(120);
    expect(estimateBpm([note('only', 60, 0, 1)])).toBe(120);
    const triad = [note('d', 74, 0, 1), note('fs', 78, 0, 1), note('a', 81, 0, 1)];
    expect(estimateKey(triad)).toBe('D');
    expect(estimateKey([])).toBe('D');
  });
});
