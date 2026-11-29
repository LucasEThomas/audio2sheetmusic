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
 * Snap a single-voice score onto a sixteenth grid and split it into measures.
 * Overlapping attacks are cut so one voice can draw them. Simultaneous pitches
 * become one chord. This is a placeholder for the later quantization milestone.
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

function roundSec(value: number): number {
  return Math.round(value * 1e6) / 1e6;
}
