import {
  Accidental,
  BarlineType,
  Beam,
  Dot,
  Formatter,
  Renderer,
  Stave,
  StaveNote,
  StaveTie,
  Voice,
} from 'vexflow/bravura';
import { midiToVexKey } from './pitch';
import { buildMeasures, durationToken, type MeasureSlot } from './quantize';
import type { Score } from './types';

export interface StaffView {
  setScore(score: Score): void;
  setActiveTime(time: number): void;
  resize(): void;
}

interface DrawnNote {
  slot: MeasureSlot;
  note: StaveNote;
}

/**
 * Draws `Score` with current VexFlow. The demo score is the only caller for now;
 * a transcriber can pass the same structure later.
 */
export function createStaff(container: HTMLElement): StaffView {
  let score: Score | null = null;
  let activeTime = -1;
  let activeKey = '';
  let lastWidth = 0;

  const api: StaffView = {
    setScore(next) {
      score = next;
      activeKey = '';
      draw();
    },
    setActiveTime(time) {
      activeTime = time;
      const key = activeSlotKey(score, time);
      if (key === activeKey) return;
      activeKey = key;
      draw();
    },
    resize() {
      const width = container.clientWidth;
      if (Math.abs(width - lastWidth) < 8) return;
      draw();
    },
  };

  function draw(): void {
    if (!score) return;
    lastWidth = container.clientWidth;
    container.replaceChildren();
    try {
      renderScore(container, score, activeTime);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Could not draw the staff.';
      const paragraph = document.createElement('p');
      paragraph.className = 'staff-error';
      paragraph.textContent = message;
      container.replaceChildren(paragraph);
    }
  }

  return api;
}

function activeSlotKey(score: Score | null, time: number): string {
  if (!score || time < 0) return '';
  const measures = buildMeasures(score);
  for (let measure = 0; measure < measures.length; measure++) {
    const slots = measures[measure];
    for (let index = 0; index < slots.length; index++) {
      const slot = slots[index];
      if (slot.kind === 'note' && time >= slot.startSec && time < slot.endSec) {
        return `${measure}:${index}`;
      }
    }
  }
  return '';
}

function renderScore(container: HTMLElement, score: Score, activeTime: number): void {
  const measures = buildMeasures(score);
  const available = Math.max(320, container.clientWidth || 720);
  const perRow = available >= 980 ? 2 : 1;
  const gap = 18;
  const staveWidth = Math.floor((available - gap * (perRow - 1)) / perRow);
  const rowHeight = 188;
  const rows = Math.ceil(measures.length / perRow);
  const height = rows * rowHeight + 8;

  const renderer = new Renderer(container as HTMLDivElement, Renderer.Backends.SVG);
  renderer.resize(available, height);
  const context = renderer.getContext();
  const drawn: DrawnNote[] = [];

  measures.forEach((slots, measureIndex) => {
    const row = Math.floor(measureIndex / perRow);
    const column = measureIndex % perRow;
    const x = column * (staveWidth + gap);
    const y = 24 + row * rowHeight;
    const stave = new Stave(x, y, staveWidth);
    if (column === 0) {
      stave.addClef('treble').addKeySignature(score.keySignature);
    } else {
      stave.setBegBarType(BarlineType.NONE);
    }
    if (measureIndex === 0) {
      stave.addTimeSignature(`${score.timeSignature.beats}/${score.timeSignature.beatValue}`);
    }
    if (measureIndex === measures.length - 1) stave.setEndBarType(BarlineType.END);
    stave.setContext(context).draw();

    const tickables = slots.map((slot) => {
      const note = makeNote(slot, score.keySignature);
      if (slot.kind === 'note' && activeTime >= slot.startSec && activeTime < slot.endSec) {
        note.setStyle({ fillStyle: '#9a3412', strokeStyle: '#9a3412' });
      }
      drawn.push({ slot, note });
      return note;
    });

    const voice = new Voice({
      numBeats: score.timeSignature.beats,
      beatValue: score.timeSignature.beatValue,
    });
    voice.addTickables(tickables);
    Accidental.applyAccidentals([voice], score.keySignature);
    const beams = Beam.generateBeams(tickables);
    const noteWidth = Math.max(48, stave.getNoteEndX() - stave.getNoteStartX() - 10);
    new Formatter().joinVoices([voice]).format([voice], noteWidth);
    voice.draw(context, stave);
    for (const beam of beams) beam.setContext(context).draw();
  });

  for (let i = 0; i < drawn.length; i++) {
    const current = drawn[i];
    if (!current.slot.tieToNext) continue;
    const next = drawn.slice(i + 1).find((item) => item.slot.kind === 'note');
    if (!next) continue;
    const sameSystem = Math.abs((current.note.getStave()?.getY() ?? 0) - (next.note.getStave()?.getY() ?? 0)) < 24;
    if (!sameSystem) continue;
    new StaveTie({ firstNote: current.note, lastNote: next.note }).setContext(context).draw();
  }
}

function makeNote(slot: MeasureSlot, keySignature: string): StaveNote {
  const rest = slot.kind === 'rest';
  const token = durationToken(slot.sixteenths, rest);
  const note = new StaveNote({
    keys: rest ? ['b/4'] : slot.pitches.map((midi) => midiToVexKey(midi, keySignature)),
    duration: token,
    clef: 'treble',
    autoStem: !rest,
  });
  if (token.includes('d')) Dot.buildAndAttach([note], { all: true });
  return note;
}
