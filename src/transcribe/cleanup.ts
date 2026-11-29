import { OPEN_STRINGS } from '../notation/pitch';
import type { NoteEvent } from '../notation/types';
import { retainMusicalVoices } from './salience';
import { mergeSamePitch } from './score';

/** Open G. Notes below this are under the fiddle's range when the filter is on. */
export const FIDDLE_LOW = OPEN_STRINGS[0].midi;

export interface CleanupOptions {
  /** Drop a weak note that sits on a harmonic or a semitone beside a stronger one. */
  suppressGhosts: boolean;
  /** Keep G3 and above. The spectrogram still ends at C8. */
  fiddleRange: boolean;
}

export const DEFAULT_CLEANUP: CleanupOptions = {
  suppressGhosts: true,
  fiddleRange: true,
};

/**
 * Post-process a decoded note list. The model matrices are not touched, so the
 * same output can be cleaned again when a control changes.
 */
export function cleanupNotes(notes: NoteEvent[], options: CleanupOptions): NoteEvent[] {
  let next = notes.map((note) => ({ ...note, pitches: [...note.pitches] }));
  if (options.fiddleRange) {
    next = next.filter((note) => note.pitches.every((pitch) => pitch >= FIDDLE_LOW && pitch <= 108));
  }
  if (options.suppressGhosts) {
    next = suppressGhosts(next);
    next = retainMusicalVoices(next);
  }
  return mergeSamePitch(next, 0.05).sort((a, b) => a.start - b.start || a.pitches[0] - b.pitches[0]);
}

function suppressGhosts(notes: NoteEvent[]): NoteEvent[] {
  const ranked = [...notes].sort((a, b) => strength(b) - strength(a) || a.start - b.start);
  const kept: NoteEvent[] = [];
  for (const note of ranked) {
    const pitch = note.pitches[0];
    if (pitch == null) continue;
    const ghost = kept.some((other) => isGhost(note, pitch, other));
    if (!ghost) kept.push(note);
  }
  return kept;
}

function isGhost(note: NoteEvent, pitch: number, other: NoteEvent): boolean {
  const otherPitch = other.pitches[0];
  if (otherPitch == null) return false;
  const interval = pitch - otherPitch;
  const harmonic = interval === 12 || interval === 19 || interval === 24 || interval === 28 || interval === 36;
  const neighbor = Math.abs(interval) === 1;
  if (!harmonic && !neighbor) return false;
  // A short note one octave above a much longer one is the tune over a drone.
  if (interval === 12 && other.duration > note.duration * 2 && note.duration <= 1.2) return false;
  const overlap = Math.min(note.start + note.duration, other.start + other.duration) - Math.max(note.start, other.start);
  const alongside = note.start >= other.start - 0.03 && note.start <= other.start + other.duration + 0.04;
  if (harmonic && overlap < Math.min(note.duration, other.duration) * 0.45) return false;
  if (neighbor && overlap <= 0.02 && !alongside) return false;
  return strength(note) < strength(other) * 0.72;
}

function strength(note: NoteEvent): number {
  return note.confidence ?? note.velocity ?? 0.5;
}
