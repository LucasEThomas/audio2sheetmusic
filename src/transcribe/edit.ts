import type { NoteEvent } from '../notation/types';
import { FIDDLE_RANGE } from '../spectrogram/scale';

export const MIN_NOTE_SECONDS = 0.05;

let noteSerial = 0;

export function nextNoteId(): string {
  noteSerial += 1;
  return `n${noteSerial.toString(36)}`;
}

export function clampPitch(pitch: number): number {
  return Math.min(FIDDLE_RANGE.maxMidi, Math.max(FIDDLE_RANGE.minMidi, Math.round(pitch)));
}

export function sameMusic(a: NoteEvent[], b: NoteEvent[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    const left = a[i];
    const right = b[i];
    if (left.start !== right.start || left.duration !== right.duration) return false;
    if (left.pitches.length !== right.pitches.length) return false;
    for (let p = 0; p < left.pitches.length; p++) {
      if (left.pitches[p] !== right.pitches[p]) return false;
    }
  }
  return true;
}

export function moveNote(
  notes: NoteEvent[],
  id: string,
  start: number,
  pitch: number,
  audioDuration = 0,
): NoteEvent[] {
  return notes.map((note) => {
    if (note.id !== id) return note;
    let nextStart = Math.max(0, start);
    if (audioDuration > 0) nextStart = Math.min(nextStart, Math.max(0, audioDuration - note.duration));
    return { ...note, start: roundSec(nextStart), pitches: [clampPitch(pitch)] };
  });
}

export function resizeNoteStart(notes: NoteEvent[], id: string, start: number): NoteEvent[] {
  return notes.map((note) => {
    if (note.id !== id) return note;
    const end = note.start + note.duration;
    const nextStart = Math.min(Math.max(0, start), end - MIN_NOTE_SECONDS);
    return { ...note, start: roundSec(nextStart), duration: roundSec(end - nextStart) };
  });
}

export function resizeNoteEnd(notes: NoteEvent[], id: string, end: number, audioDuration = 0): NoteEvent[] {
  return notes.map((note) => {
    if (note.id !== id) return note;
    let nextEnd = Math.max(note.start + MIN_NOTE_SECONDS, end);
    if (audioDuration > 0) nextEnd = Math.min(audioDuration, nextEnd);
    if (nextEnd < note.start + MIN_NOTE_SECONDS) nextEnd = note.start + MIN_NOTE_SECONDS;
    return { ...note, duration: roundSec(nextEnd - note.start) };
  });
}

export function deleteNote(notes: NoteEvent[], id: string): NoteEvent[] {
  return notes.filter((note) => note.id !== id);
}

export function addNote(
  notes: NoteEvent[],
  spec: { start: number; duration: number; pitch: number; id?: string },
  audioDuration = 0,
): { notes: NoteEvent[]; id: string } {
  const id = spec.id ?? nextNoteId();
  let start = Math.max(0, spec.start);
  let duration = Math.max(MIN_NOTE_SECONDS, spec.duration);
  if (audioDuration > 0) {
    start = Math.min(start, Math.max(0, audioDuration - MIN_NOTE_SECONDS));
    duration = Math.min(duration, Math.max(MIN_NOTE_SECONDS, audioDuration - start));
  }
  const note: NoteEvent = {
    id,
    pitches: [clampPitch(spec.pitch)],
    start: roundSec(start),
    duration: roundSec(duration),
    confidence: 1,
    velocity: 0.8,
  };
  const next = [...notes, note].sort((a, b) => a.start - b.start || a.pitches[0] - b.pitches[0]);
  return { notes: next, id };
}

export function nudgeNote(
  notes: NoteEvent[],
  id: string,
  deltaPitch: number,
  deltaTime: number,
  audioDuration = 0,
): NoteEvent[] {
  const note = notes.find((item) => item.id === id);
  if (!note) return notes;
  return moveNote(notes, id, note.start + deltaTime, note.pitches[0] + deltaPitch, audioDuration);
}

export function nudgeNoteLength(notes: NoteEvent[], id: string, delta: number, audioDuration = 0): NoteEvent[] {
  const note = notes.find((item) => item.id === id);
  if (!note) return notes;
  return resizeNoteEnd(notes, id, note.start + note.duration + delta, audioDuration);
}

export class EditHistory {
  private past: NoteEvent[][] = [];
  private future: NoteEvent[][] = [];
  private present: NoteEvent[];

  constructor(initial: NoteEvent[]) {
    this.present = initial;
  }

  get current(): NoteEvent[] {
    return this.present;
  }

  get canUndo(): boolean {
    return this.past.length > 0;
  }

  get canRedo(): boolean {
    return this.future.length > 0;
  }

  commit(next: NoteEvent[]): void {
    if (sameMusic(this.present, next)) return;
    this.past.push(this.present);
    if (this.past.length > 100) this.past.shift();
    this.present = next;
    this.future = [];
  }

  undo(): NoteEvent[] {
    const previous = this.past.pop();
    if (!previous) return this.present;
    this.future.push(this.present);
    this.present = previous;
    return this.present;
  }

  redo(): NoteEvent[] {
    const next = this.future.pop();
    if (!next) return this.present;
    this.past.push(this.present);
    this.present = next;
    return this.present;
  }

  reset(next: NoteEvent[]): void {
    this.past = [];
    this.future = [];
    this.present = next;
  }
}

function roundSec(value: number): number {
  return Math.round(value * 1000) / 1000;
}
