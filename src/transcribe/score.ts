import type { NoteEvent } from '../notation/types';

/** Notes that start within this window and have similar lengths are written as a chord. */
const CHORD_WINDOW_SEC = 0.06;
const SAME_PITCH_GAP_SEC = 0.03;

const MAJOR = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88];
const MINOR = [6.33, 2.68, 3.52, 5.38, 2.6, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17];

const KEYS: ReadonlyArray<{ name: string; tonic: number; mode: 'major' | 'minor' }> = [
  { name: 'C', tonic: 0, mode: 'major' },
  { name: 'G', tonic: 7, mode: 'major' },
  { name: 'D', tonic: 2, mode: 'major' },
  { name: 'A', tonic: 9, mode: 'major' },
  { name: 'E', tonic: 4, mode: 'major' },
  { name: 'F', tonic: 5, mode: 'major' },
  { name: 'Bb', tonic: 10, mode: 'major' },
  { name: 'Eb', tonic: 3, mode: 'major' },
  { name: 'Am', tonic: 9, mode: 'minor' },
  { name: 'Em', tonic: 4, mode: 'minor' },
  { name: 'Bm', tonic: 11, mode: 'minor' },
  { name: 'Dm', tonic: 2, mode: 'minor' },
  { name: 'Gm', tonic: 7, mode: 'minor' },
];

/**
 * Join re-articulations of the same pitch that overlap or nearly touch.
 * Copies every event, so the editor's list is not mutated.
 */
export function mergeSamePitch(notes: NoteEvent[], gapSec = SAME_PITCH_GAP_SEC): NoteEvent[] {
  const singles = notes.flatMap((note) =>
    note.pitches.map((pitch) => ({ ...note, pitches: [pitch] })),
  );
  singles.sort((a, b) => a.pitches[0] - b.pitches[0] || a.start - b.start);
  const merged: NoteEvent[] = [];
  for (const note of singles) {
    const last = merged[merged.length - 1];
    if (
      last &&
      last.pitches[0] === note.pitches[0] &&
      note.start <= last.start + last.duration + gapSec &&
      !separatedByAnotherPitch(last, note, singles)
    ) {
      const end = Math.max(last.start + last.duration, note.start + note.duration);
      last.duration = roundSec(end - last.start);
      last.confidence = Math.max(last.confidence ?? 0, note.confidence ?? 0);
      last.velocity = Math.max(last.velocity ?? 0, note.velocity ?? 0);
      continue;
    }
    merged.push({ ...note, pitches: [note.pitches[0]] });
  }
  return merged;
}

/**
 * Near-simultaneous pitches of similar length become one chord.
 * This does not glue the same pitch across successive attacks.
 */
export function groupChords(notes: NoteEvent[]): NoteEvent[] {
  const singles = notes.flatMap((note) => note.pitches.map((pitch) => ({ ...note, pitches: [pitch] })));
  const sorted = singles.sort((a, b) => a.start - b.start || a.pitches[0] - b.pitches[0]);
  const clusters: NoteEvent[][] = [];
  for (const note of sorted) {
    const cluster = clusters[clusters.length - 1];
    if (cluster && canJoin(cluster, note)) cluster.push(note);
    else clusters.push([note]);
  }
  return clusters.map((group) => {
    const start = Math.min(...group.map((note) => note.start));
    const end = Math.max(...group.map((note) => note.start + note.duration));
    const pitches = [...new Set(group.flatMap((note) => note.pitches))].sort((a, b) => a - b);
    return {
      id: group.map((note) => note.id).join('+'),
      pitches,
      start: roundSec(start),
      duration: roundSec(Math.max(0.02, end - start)),
      confidence: group.reduce((max, note) => Math.max(max, note.confidence ?? 0), 0),
      velocity: group.reduce((max, note) => Math.max(max, note.velocity ?? 0), 0),
    };
  });
}

/** Merge broken attacks, then group double-stops. Used for the status count. */
export function prepareForStaff(notes: NoteEvent[]): NoteEvent[] {
  return groupChords(mergeSamePitch(notes));
}

/**
 * A later attack of the same pitch is a new note when a different pitch
 * sounds between them, as in a trill. A gap with nothing in it is a split
 * of one note and still merges.
 */
function separatedByAnotherPitch(before: NoteEvent, after: NoteEvent, all: NoteEvent[]): boolean {
  const gapStart = before.start + before.duration;
  const gapEnd = after.start;
  if (gapEnd <= gapStart) return false;
  return all.some((other) => {
    if (other === before || other === after) return false;
    if (other.pitches[0] === before.pitches[0]) return false;
    return other.start < gapEnd && other.start + other.duration > gapStart;
  });
}

function canJoin(cluster: NoteEvent[], note: NoteEvent): boolean {
  const start = Math.min(...cluster.map((item) => item.start));
  if (note.start - start > CHORD_WINDOW_SEC) return false;
  const clusterEnd = Math.max(...cluster.map((item) => item.start + item.duration));
  const clusterDuration = clusterEnd - start;
  const overlap = Math.min(clusterEnd, note.start + note.duration) - note.start;
  if (overlap <= 0) return false;
  const longer = Math.max(clusterDuration, note.duration);
  const shorter = Math.min(clusterDuration, note.duration);
  return shorter >= longer * 0.45 && overlap >= shorter * 0.5;
}

/** Quarter-note tempo that best explains the gaps between note starts. */
export function estimateBpm(notes: NoteEvent[]): number {
  const onsets = uniqueOnsets(notes);
  if (onsets.length < 4) return 120;
  const intervals: number[] = [];
  for (let i = 1; i < onsets.length; i++) {
    const gap = onsets[i] - onsets[i - 1];
    if (gap >= 0.18 && gap <= 1.2) intervals.push(gap);
  }
  if (intervals.length < 3) return 120;
  let bestBpm = 120;
  let bestScore = -Infinity;
  for (let bpm = 50; bpm <= 200; bpm++) {
    const beat = 60 / bpm;
    let score = 0;
    for (const gap of intervals) {
      const beats = gap / beat;
      let nearest = 1;
      let error = Infinity;
      for (const candidate of [0.5, 1, 2, 3, 4]) {
        const next = Math.abs(beats - candidate);
        if (next < error) {
          error = next;
          nearest = candidate;
        }
      }
      const fit = Math.max(0, 1 - error * 4);
      // A gap that is one beat outranks the same gap read as an eighth or a half.
      const role = nearest === 1 ? 1 : nearest === 0.5 ? 0.92 : 1 / nearest;
      score += fit * role;
    }
    if (score > bestScore) {
      bestScore = score;
      bestBpm = bpm;
    }
  }
  return bestBpm;
}

/** A short Krumhansl-style guess. The staff control can override it. */
export function estimateKey(notes: NoteEvent[]): string {
  const histogram = new Array<number>(12).fill(0);
  for (const note of notes) {
    const weight = Math.max(0.05, note.duration);
    for (const pitch of note.pitches) histogram[((pitch % 12) + 12) % 12] += weight;
  }
  const total = histogram.reduce((sum, value) => sum + value, 0);
  if (total <= 0) return 'D';
  let best = 'D';
  let bestScore = -Infinity;
  for (const key of KEYS) {
    const profile = key.mode === 'major' ? MAJOR : MINOR;
    let score = 0;
    for (let degree = 0; degree < 12; degree++) score += histogram[(key.tonic + degree) % 12] * profile[degree];
    if (score > bestScore) {
      bestScore = score;
      best = key.name;
    }
  }
  return best;
}

function uniqueOnsets(notes: NoteEvent[]): number[] {
  const times = notes.map((note) => Math.round(note.start * 100) / 100);
  return [...new Set(times)].sort((a, b) => a - b);
}

function roundSec(value: number): number {
  return Math.round(value * 1000) / 1000;
}
