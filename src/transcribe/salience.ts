import type { NoteEvent } from '../notation/types';

/**
 * Intervals that are part of the harmonic series, in semitones.
 * A weaker note at one of these distances from a louder one is usually a
 * partial, not a second voice.
 */
const HARMONIC_INTERVALS = new Set([12, 19, 24, 28, 36]);

/** Double-stops a fiddle actually plays: thirds, fourth, fifth, sixths, octave. */
const CONSONANT_INTERVALS = new Set([3, 4, 5, 7, 8, 9, 12]);

/**
 * Drop invented second voices while keeping real double-stops and drones.
 *
 * Basic Pitch reports lower partials, sympathetic open strings, and the tail
 * of a note as extra pitches. Any overlap used to become a second voice.
 * The melodic path is the chain of notes that best explains the take. A
 * second note survives only when it is a double-stop (notes that start
 * together, with similar length and strength, at a consonant interval) or a
 * drone (a long salient pitch under a moving line, and not itself a harmonic
 * of that line).
 */
export function retainMusicalVoices(notes: NoteEvent[]): NoteEvent[] {
  const list = notes.flatMap((note) => note.pitches.map((pitch) => ({ ...note, pitches: [pitch] })));
  const withoutTails = list.filter((note) => !isReverbTail(note, list));
  const withoutPartials = withoutTails.filter((note) => !isLowerPartial(note, withoutTails));
  return collapseToRealVoices(withoutPartials);
}

function collapseToRealVoices(notes: NoteEvent[]): NoteEvent[] {
  if (notes.length === 0) return [];
  const path = melodicPath(notes);
  const pathSet = new Set(path);
  const doubles = new Set<NoteEvent>();
  const drones = new Set<NoteEvent>();
  for (const note of notes) {
    if (isDrone(note, notes)) drones.add(note);
  }
  for (let i = 0; i < notes.length; i++) {
    for (let j = i + 1; j < notes.length; j++) {
      const left = notes[i];
      const right = notes[j];
      if (left && right && isDoubleStop(left, right)) {
        doubles.add(left);
        doubles.add(right);
      }
    }
  }
  const kept = notes.filter((note) => {
    if (drones.has(note) || doubles.has(note)) return true;
    if (isWeakerPartial(note, notes)) return false;
    if (pathSet.has(note)) return true;
    return !path.some((item) => overlapSeconds(note, item) > 0.05);
  });
  // Any leftover overlap that is not a chord or a drone becomes a second voice
  // on the staff, including a few dozen milliseconds of legato. End the earlier
  // melody note as the next one begins.
  separateMelody(kept, drones);
  return kept.filter((note) => drones.has(note) || doubles.has(note) || note.duration >= 0.02);
}

/**
 * Best chain through the note list. Overlapping notes can both stay when
 * they are successive melody notes; a sustained partial under several of
 * them scores worse than the line it sits under, so it falls off the path.
 */
function melodicPath(notes: NoteEvent[]): NoteEvent[] {
  const sorted = [...notes].sort((a, b) => a.start - b.start || pitchOf(a) - pitchOf(b));
  const count = sorted.length;
  if (count === 0) return [];
  const base = sorted.map((note) => noteScore(note, sorted));
  const score = base.slice();
  const previous = new Array<number>(count).fill(-1);
  for (let i = 0; i < count; i++) {
    const current = sorted[i];
    if (!current) continue;
    for (let j = 0; j < i; j++) {
      const prior = sorted[j];
      if (!prior) continue;
      const candidate = score[j] + base[i] - transitionCost(prior, current);
      if (candidate > score[i]) {
        score[i] = candidate;
        previous[i] = j;
      }
    }
  }
  let end = 0;
  for (let i = 1; i < count; i++) {
    if (score[i] > score[end]) end = i;
  }
  const path: NoteEvent[] = [];
  for (let index = end; index >= 0; index = previous[index] ?? -1) {
    const note = sorted[index];
    if (note) path.push(note);
  }
  path.reverse();
  return path;
}

function noteScore(note: NoteEvent, all: NoteEvent[]): number {
  let overlaps = 0;
  let lowerPartial = false;
  for (const other of all) {
    if (other === note) continue;
    const overlap = overlapSeconds(note, other);
    if (overlap > 0.08) overlaps += 1;
    const interval = pitchOf(other) - pitchOf(note);
    if (overlap > 0.08 && HARMONIC_INTERVALS.has(interval) && !isDoubleStop(note, other)) lowerPartial = true;
  }
  const strength = strengthOf(note);
  return strength * Math.min(note.duration, 0.4) + strength * 0.18 - overlaps * 0.15 - (lowerPartial ? 0.55 : 0);
}

function transitionCost(before: NoteEvent, after: NoteEvent): number {
  const overlap = overlapSeconds(before, after);
  const interval = Math.abs(pitchOf(after) - pitchOf(before));
  const gap = Math.max(0, after.start - (before.start + before.duration));
  let cost = interval * 0.03 + Math.min(gap, 0.8) * 0.04;
  if (overlap > 0.05) cost += overlap * 0.35;
  if (overlap > 0.05 && HARMONIC_INTERVALS.has(interval) && !isDoubleStop(before, after)) cost += 0.8;
  return cost;
}

/** End a melody note as the next one starts. A double-stop keeps both pitches through the same ending. */
function separateMelody(notes: NoteEvent[], drones: Set<NoteEvent>): void {
  const melody = notes
    .filter((note) => !drones.has(note))
    .sort((a, b) => a.start - b.start || pitchOf(a) - pitchOf(b));
  for (let i = 0; i < melody.length - 1; i++) {
    const note = melody[i];
    const next = melody[i + 1];
    if (!note || !next || isDoubleStop(note, next)) continue;
    const limit = next.start - 0.012;
    if (note.start + note.duration <= limit) continue;
    const room = limit - note.start;
    if (room < 0.04) {
      note.duration = 0.02;
      continue;
    }
    const end = note.start + room;
    note.duration = room;
    for (const other of melody) {
      if (other !== note && isDoubleStop(note, other) && other.start + other.duration > end) {
        other.duration = Math.max(0.05, end - other.start);
      }
    }
  }
}

function isWeakerPartial(note: NoteEvent, all: NoteEvent[]): boolean {
  return all.some((other) => {
    if (other === note) return false;
    const interval = pitchOf(note) - pitchOf(other);
    const distance = Math.abs(interval);
    if (!HARMONIC_INTERVALS.has(distance) || overlapSeconds(note, other) < 0.05) return false;
    if (interval === 12 && other.duration > note.duration * 2 && note.duration <= 1.2) return false;
    if (isDoubleStop(note, other)) return false;
    return strengthOf(note) < strengthOf(other) * 0.8;
  });
}

function isDoubleStop(a: NoteEvent, b: NoteEvent): boolean {
  if (Math.abs(a.start - b.start) > 0.06) return false;
  const interval = Math.abs(pitchOf(a) - pitchOf(b));
  if (!CONSONANT_INTERVALS.has(interval)) return false;
  const longer = Math.max(a.duration, b.duration);
  const shorter = Math.min(a.duration, b.duration);
  if (longer <= 0 || shorter < 0.18 || shorter < longer * 0.55) return false;
  const overlap = overlapSeconds(a, b);
  if (overlap < shorter * 0.5) return false;
  const strong = Math.max(strengthOf(a), strengthOf(b));
  const weak = Math.min(strengthOf(a), strengthOf(b));
  return strong > 0 && weak >= strong * 0.62;
}

function isDrone(note: NoteEvent, all: NoteEvent[]): boolean {
  if (note.duration < 1.7) return false;
  const overlaps = all.filter(
    (other) => other !== note && pitchOf(other) !== pitchOf(note) && overlapSeconds(note, other) > 0.15,
  );
  if (overlaps.length === 0) return false;
  const distinct = new Set(overlaps.map(pitchOf));
  if (distinct.size < 2 && note.duration < 2.4) return false;
  const harmonic = overlaps.every((other) => HARMONIC_INTERVALS.has(Math.abs(pitchOf(other) - pitchOf(note))));
  const strongest = Math.max(...overlaps.map(strengthOf));
  if (harmonic && strengthOf(note) < strongest * 0.9) return false;
  return strengthOf(note) >= 0.3;
}

/** A short, weaker copy that begins as a louder note is already dying away. */
function isReverbTail(note: NoteEvent, all: NoteEvent[]): boolean {
  if (note.duration > 0.45) return false;
  return all.some((other) => {
    if (other === note || other.duration < note.duration + 0.05) return false;
    const interval = Math.abs(pitchOf(note) - pitchOf(other));
    if (interval !== 0 && interval !== 12) return false;
    const otherEnd = other.start + other.duration;
    const decayStart = otherEnd - Math.min(0.35, other.duration * 0.45);
    const startsInDecay = note.start >= decayStart && note.start <= otherEnd + 0.12;
    if (!startsInDecay) return false;
    return strengthOf(note) < strengthOf(other) * 0.7;
  });
}

/**
 * A note an octave, a twelfth, or two octaves under a louder concurrent note.
 * A real octave double-stop is similar in strength and length, so it stays.
 * A long drone under a moving line is not a partial of that line.
 */
function isLowerPartial(note: NoteEvent, all: NoteEvent[]): boolean {
  const higher = all.filter(
    (other) => other !== note && pitchOf(other) > pitchOf(note) && overlapSeconds(note, other) > 0.06,
  );
  const related = higher.filter((other) => HARMONIC_INTERVALS.has(pitchOf(other) - pitchOf(note)));
  if (related.length === 0) return false;
  if (isDrone(note, all)) return false;
  if (related.length === 1 && higher.length === 1 && isDoubleStop(note, related[0]!)) return false;
  const strongest = Math.max(...related.map(strengthOf));
  const covered = related.reduce((sum, other) => sum + overlapSeconds(note, other), 0) >= note.duration * 0.45;
  if (!covered) return false;
  if (strengthOf(note) < strongest * 0.78) return true;
  const moving = new Set(higher.map(pitchOf)).size >= 2;
  return moving && note.duration < 1.6 && strengthOf(note) <= strongest * 1.15;
}

function overlapSeconds(a: NoteEvent, b: NoteEvent): number {
  const start = Math.max(a.start, b.start);
  const end = Math.min(a.start + a.duration, b.start + b.duration);
  return Math.max(0, end - start);
}

function pitchOf(note: NoteEvent): number {
  return note.pitches[0] ?? 0;
}

function strengthOf(note: NoteEvent): number {
  return note.confidence ?? note.velocity ?? 0.5;
}
