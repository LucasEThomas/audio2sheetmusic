import { groupChords } from '../transcribe/score';
import type { NoteEvent, Score, TimeSignature } from './types';

/** One drawn duration. A note that crosses a barline becomes several tied slots. */
export interface MeasureSlot {
  kind: 'note' | 'rest';
  /** Length in sixteenth notes. One of 1, 2, 3, 4, 6, 8, 12, 16. */
  sixteenths: number;
  pitches: number[];
  startSec: number;
  endSec: number;
  /** True when the next note slot continues this same attack across a split. */
  tieToNext: boolean;
}

const DURATION_CATALOG = [16, 12, 8, 6, 4, 3, 2, 1];

const DURATION_TOKENS: Record<number, string> = {
  16: 'w',
  12: 'hd',
  8: 'h',
  6: 'qd',
  4: 'q',
  3: '8d',
  2: '8',
  1: '16',
};

export function sixteenthsPerBar(time: TimeSignature): number {
  if (time.beats <= 0 || time.beatValue <= 0) {
    throw new Error('Time signature must be positive');
  }
  const sixteenths = (time.beats * 16) / time.beatValue;
  if (!Number.isInteger(sixteenths) || sixteenths <= 0) {
    throw new Error('Time signature does not divide into sixteenth notes');
  }
  return sixteenths;
}

/** VexFlow duration string. Rests get a trailing "r" (`qr`, `8dr`). */
export function durationToken(sixteenths: number, rest: boolean): string {
  const token = DURATION_TOKENS[sixteenths];
  if (!token) throw new Error(`No standard duration for ${sixteenths} sixteenths`);
  return rest ? `${token}r` : token;
}

interface GridNote {
  index: number;
  length: number;
  pitches: number[];
}

/**
 * Snap one voice onto a sixteenth grid and split it into measures.
 * Notes that still overlap inside this voice are cut so the voice can be drawn.
 * Simultaneous pitches become one chord. Polyphony belongs in `buildVoices`.
 */
export function buildMeasures(score: Score): MeasureSlot[][] {
  if (!(score.bpm > 0) || !Number.isFinite(score.bpm)) {
    throw new Error('Tempo must be a positive number');
  }
  const perBar = sixteenthsPerBar(score.timeSignature);
  const gridSec = 60 / score.bpm / 4;
  const notes = toGrid(score.notes, gridSec);
  const measures: MeasureSlot[][] = [];
  let cursor = 0;

  const pushSpan = (kind: 'note' | 'rest', pitches: number[], startIndex: number, length: number) => {
    let left = length;
    let index = startIndex;
    while (left > 0) {
      const room = perBar - (index % perBar);
      let take = 0;
      for (const size of DURATION_CATALOG) {
        if (size <= left && size <= room) {
          take = size;
          break;
        }
      }
      if (take === 0) throw new Error('Could not split a duration into note values');
      const bar = Math.floor(index / perBar);
      while (measures.length <= bar) measures.push([]);
      measures[bar].push({
        kind,
        sixteenths: take,
        pitches: kind === 'note' ? pitches : [],
        startSec: roundSec(index * gridSec),
        endSec: roundSec((index + take) * gridSec),
        tieToNext: kind === 'note' && left > take,
      });
      left -= take;
      index += take;
    }
  };

  for (const item of notes) {
    if (item.index > cursor) {
      pushSpan('rest', [], cursor, item.index - cursor);
      cursor = item.index;
    }
    if (item.length > 0 && item.index >= cursor) {
      pushSpan('note', item.pitches, item.index, item.length);
      cursor = item.index + item.length;
    }
  }

  if (measures.length === 0) {
    pushSpan('rest', [], 0, perBar);
  } else {
    const end = Math.ceil(cursor / perBar) * perBar;
    if (end > cursor) pushSpan('rest', [], cursor, end - cursor);
  }

  return measures;
}

function toGrid(events: NoteEvent[], gridSec: number): GridNote[] {
  const sorted = [...events].sort((a, b) => a.start - b.start || a.pitches[0] - b.pitches[0]);
  const items: GridNote[] = [];
  for (const event of sorted) {
    const pitches = [...new Set(event.pitches.filter((pitch) => Number.isInteger(pitch) && pitch >= 0 && pitch <= 127))].sort(
      (a, b) => a - b,
    );
    if (pitches.length === 0 || !(event.duration > 0)) continue;
    const index = Math.max(0, Math.round(event.start / gridSec));
    const length = Math.max(1, Math.round(event.duration / gridSec));
    const last = items[items.length - 1];
    if (last && last.index === index) {
      last.pitches = [...new Set([...last.pitches, ...pitches])].sort((a, b) => a - b);
      last.length = Math.min(last.length, length);
      continue;
    }
    if (last && index < last.index + last.length) {
      last.length = Math.max(0, index - last.index);
      if (last.length === 0) items.pop();
    }
    items.push({ index, length, pitches });
  }
  return items.filter((item) => item.length > 0);
}

/**
 * Two voices on the same grid. Onsets that belong together stay a chord in the
 * upper voice. A note that keeps sounding under other notes, such as a drone,
 * is the lower voice and is held with ties instead of being cut off.
 * Each voice in a measure sums to the bar.
 */
export function buildVoices(score: Score): MeasureSlot[][][] {
  const [upper, lower] = splitVoices(score.notes);
  const upperMeasures = buildMeasures({ ...score, notes: upper });
  if (lower.length === 0) return upperMeasures.map((measure) => [measure]);
  const lowerMeasures = buildMeasures({ ...score, notes: lower });
  const count = Math.max(upperMeasures.length, lowerMeasures.length);
  const perBar = sixteenthsPerBar(score.timeSignature);
  const gridSec = 60 / score.bpm / 4;
  const measures: MeasureSlot[][][] = [];
  for (let index = 0; index < count; index++) {
    measures.push([
      upperMeasures[index] ?? restBar(index, perBar, gridSec),
      lowerMeasures[index] ?? restBar(index, perBar, gridSec),
    ]);
  }
  return measures;
}

/** Upper voice, then lower voice. The lower list is empty when one voice is enough. */
export function splitVoices(notes: NoteEvent[]): [NoteEvent[], NoteEvent[]] {
  const events = groupChords(notes);
  const upper: NoteEvent[] = [];
  const lower: NoteEvent[] = [];
  const sorted = [...events].sort((a, b) => a.start - b.start || averagePitch(b) - averagePitch(a));
  for (const note of sorted) {
    const top = upper[upper.length - 1];
    const bottom = lower[lower.length - 1];
    const hitsTop = overlaps(note, top);
    const hitsBottom = overlaps(note, bottom);
    if (!hitsTop) {
      upper.push(note);
      continue;
    }
    if (!hitsBottom && averagePitch(note) > averagePitch(top) && !overlaps(top, bottom)) {
      upper.pop();
      lower.push(top);
      upper.push(note);
      continue;
    }
    lower.push(note);
  }
  return [upper, lower];
}

function overlaps(a: NoteEvent | undefined, b: NoteEvent | undefined): boolean {
  if (!a || !b) return false;
  return a.start < b.start + b.duration - 1e-3 && b.start < a.start + a.duration - 1e-3;
}

function averagePitch(note: NoteEvent | undefined): number {
  if (!note || note.pitches.length === 0) return 0;
  return note.pitches.reduce((sum, pitch) => sum + pitch, 0) / note.pitches.length;
}

function restBar(measureIndex: number, perBar: number, gridSec: number): MeasureSlot[] {
  const slots: MeasureSlot[] = [];
  let left = perBar;
  let index = measureIndex * perBar;
  while (left > 0) {
    const room = perBar - (index % perBar);
    let take = 0;
    for (const size of DURATION_CATALOG) {
      if (size <= left && size <= room) {
        take = size;
        break;
      }
    }
    if (take === 0) throw new Error('Could not fill a bar with rests');
    slots.push({
      kind: 'rest',
      sixteenths: take,
      pitches: [],
      startSec: roundSec(index * gridSec),
      endSec: roundSec((index + take) * gridSec),
      tieToNext: false,
    });
    left -= take;
    index += take;
  }
  return slots;
}

function roundSec(value: number): number {
  return Math.round(value * 1e6) / 1e6;
}
