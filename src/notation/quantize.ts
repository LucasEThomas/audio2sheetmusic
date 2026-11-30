import { groupChords } from '../transcribe/score';
import type { NoteEvent, Score, TimeSignature } from './types';

/**
 * One drawn duration. A note that crosses a barline becomes several tied slots.
 * Lengths are in quanta: 48 per quarter, so a 64th note is 3 and a 32nd is 6.
 * Triplet values (a quarter divided by 12) are 4, 8, 16, and 32.
 */
export interface MeasureSlot {
  kind: 'note' | 'rest';
  units: number;
  pitches: number[];
  startSec: number;
  endSec: number;
  /** True when the next note slot continues this same attack across a split. */
  tieToNext: boolean;
  /** Set when this slot is one note of a 3:2 tuplet. */
  tuplet?: TupletMark;
}

export interface TupletMark {
  group: number;
  place: 'start' | 'middle' | 'stop';
  actual: number;
  normal: number;
}

/** Quanta in a quarter note. 48 is the least common multiple of 16 and 12. */
export const QUANTA_PER_QUARTER = 48;
/** Binary step: one 64th note. */
const BINARY_STEP = 3;
/** Triplet step: one 32nd-note triplet, a twelfth of a quarter. */
const TRIPLET_STEP = 4;

const DURATION_CATALOG = [192, 144, 96, 72, 48, 36, 32, 24, 18, 16, 12, 9, 8, 6, 4, 3];

const DURATION_TOKENS: Record<number, string> = {
  192: 'w',
  144: 'hd',
  96: 'h',
  72: 'qd',
  48: 'q',
  36: '8d',
  32: 'q',
  24: '8',
  18: '16d',
  16: '8',
  12: '16',
  9: '32d',
  8: '16',
  6: '32',
  4: '32',
  3: '64',
};

const TUPLET_UNITS = new Set([32, 16, 8, 4]);

export function unitsPerBar(time: TimeSignature): number {
  if (time.beats <= 0 || time.beatValue <= 0) {
    throw new Error('Time signature must be positive');
  }
  const units = (time.beats * QUANTA_PER_QUARTER * 4) / time.beatValue;
  if (!Number.isInteger(units) || units <= 0) {
    throw new Error('Time signature does not divide into the quantization grid');
  }
  return units;
}

/** VexFlow duration string. Rests get a trailing "r" (`qr`, `8dr`). */
export function durationToken(units: number, rest: boolean): string {
  const token = DURATION_TOKENS[units];
  if (!token) throw new Error(`No standard duration for ${units} quanta`);
  return rest ? `${token}r` : token;
}

export function isTupletValue(units: number): boolean {
  return TUPLET_UNITS.has(units);
}

/**
 * Sizes the greedy splitter may use. Tuplet lengths are only kept whole:
 * splitting one of them would leave a remainder no standard note can spell,
 * and a tuplet token is only tick-correct when the whole value stays intact.
 */
function catalogFor(length: number, tuplet: TupletMark | undefined): number[] {
  const step = length % TRIPLET_STEP === 0 && length % BINARY_STEP !== 0 ? TRIPLET_STEP : BINARY_STEP;
  return DURATION_CATALOG.filter((size) => {
    if (size % step !== 0) return false;
    if (TUPLET_UNITS.has(size) && !(tuplet && size === length)) return false;
    return true;
  });
}

interface GridNote {
  index: number;
  length: number;
  pitches: number[];
  tuplet?: TupletMark;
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
  const perBar = unitsPerBar(score.timeSignature);
  const quantum = 60 / score.bpm / QUANTA_PER_QUARTER;
  const notes = toGrid(score.notes, quantum);
  const measures: MeasureSlot[][] = [];
  let cursor = 0;

  const pushSpan = (
    kind: 'note' | 'rest',
    pitches: number[],
    startIndex: number,
    length: number,
    tuplet?: TupletMark,
  ) => {
    let left = length;
    let index = startIndex;
    while (left > 0) {
      const room = perBar - (index % perBar);
      let take = 0;
      for (const size of catalogFor(length, tuplet)) {
        if (size <= left && size <= room) {
          take = size;
          break;
        }
      }
      if (take === 0) throw new Error('Could not split a duration into note values');
      const bar = Math.floor(index / perBar);
      while (measures.length <= bar) measures.push([]);
      const whole = kind === 'note' && left === length && take === length;
      measures[bar].push({
        kind,
        units: take,
        pitches: kind === 'note' ? pitches : [],
        startSec: roundSec(index * quantum),
        endSec: roundSec((index + take) * quantum),
        tieToNext: kind === 'note' && left > take,
        tuplet: whole ? tuplet : undefined,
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
      pushSpan('note', item.pitches, item.index, item.length, item.tuplet);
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

function toGrid(events: NoteEvent[], quantum: number): GridNote[] {
  const playable = events.filter((event) => event.duration > 0 && event.pitches.length > 0);
  const step = chooseStep(playable, quantum);
  const sorted = [...playable].sort((a, b) => a.start - b.start || a.pitches[0] - b.pitches[0]);
  const items: GridNote[] = [];
  for (const event of sorted) {
    const pitches = [...new Set(event.pitches.filter((pitch) => Number.isInteger(pitch) && pitch >= 0 && pitch <= 127))].sort(
      (a, b) => a - b,
    );
    if (pitches.length === 0) continue;
    const index = Math.max(0, Math.round(event.start / (quantum * step)) * step);
    let length = Math.max(step, Math.round(event.duration / (quantum * step)) * step);
    if (step === BINARY_STEP) length = simplifyDuration(length, step);
    const last = items[items.length - 1];
    if (last && last.index === index) {
      last.pitches = [...new Set([...last.pitches, ...pitches])].sort((a, b) => a - b);
      last.length = Math.min(last.length, length);
      continue;
    }
    if (last && index < last.index + last.length) {
      // Shorten the previous note so a fast attack is not swallowed into it.
      last.length = Math.max(0, index - last.index);
      if (last.length === 0) items.pop();
    }
    items.push({ index, length, pitches });
  }
  const kept = items.filter((item) => item.length > 0);
  if (step === TRIPLET_STEP) assignTuplets(kept);
  return kept;
}

/**
 * Straight 64ths, unless the onsets and lengths sit closer to a triplet grid.
 * A 30 ms note then stays a 64th (or a 32nd triplet) instead of rounding up to a 16th.
 */
function chooseStep(events: NoteEvent[], quantum: number): number {
  if (events.length < 3) return BINARY_STEP;
  const binary = roundingError(events, quantum * BINARY_STEP);
  const triplet = roundingError(events, quantum * TRIPLET_STEP);
  if (triplet < binary * 0.75) return TRIPLET_STEP;
  return BINARY_STEP;
}

/**
 * A length that is only a 64th away from one written value becomes that value,
 * so a normal eighth is not tied to a 64th. A 30 ms note is already a 64th
 * and stays one.
 */
function simplifyDuration(length: number, step: number): number {
  let best = length;
  let bestDiff = Infinity;
  for (const size of DURATION_CATALOG) {
    if (size % step !== 0 || TUPLET_UNITS.has(size)) continue;
    const diff = Math.abs(size - length);
    if (diff < bestDiff || (diff === bestDiff && size > best)) {
      best = size;
      bestDiff = diff;
    }
  }
  return bestDiff <= step ? best : length;
}

function roundingError(events: NoteEvent[], grid: number): number {
  let error = 0;
  for (const event of events) {
    const start = Math.round(event.start / grid) * grid;
    const duration = Math.max(grid, Math.round(event.duration / grid) * grid);
    error += Math.abs(start - event.start) + Math.abs(duration - event.duration);
  }
  return error;
}

function assignTuplets(items: GridNote[]): void {
  let group = 1;
  let index = 0;
  while (index < items.length) {
    const first = items[index];
    if (!first || !TUPLET_UNITS.has(first.length)) {
      index += 1;
      continue;
    }
    const run: GridNote[] = [first];
    let cursor = first.index + first.length;
    for (let nextIndex = index + 1; nextIndex < items.length && run.length < 3; nextIndex++) {
      const next = items[nextIndex];
      if (!next || next.length !== first.length || next.index !== cursor) break;
      run.push(next);
      cursor += next.length;
    }
    if (run.length === 3) {
      run[0].tuplet = { group, place: 'start', actual: 3, normal: 2 };
      run[1].tuplet = { group, place: 'middle', actual: 3, normal: 2 };
      run[2].tuplet = { group, place: 'stop', actual: 3, normal: 2 };
      group += 1;
      index += 3;
    } else {
      index += 1;
    }
  }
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
  const perBar = unitsPerBar(score.timeSignature);
  const gridSec = 60 / score.bpm / QUANTA_PER_QUARTER;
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
      if (size % BINARY_STEP !== 0 || TUPLET_UNITS.has(size)) continue;
      if (size <= left && size <= room) {
        take = size;
        break;
      }
    }
    if (take === 0) throw new Error('Could not fill a bar with rests');
    slots.push({
      kind: 'rest',
      units: take,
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
