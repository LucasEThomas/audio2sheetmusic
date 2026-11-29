import {
  Accidental,
  BarlineType,
  Beam,
  Dot,
  Formatter,
  Fraction,
  Renderer,
  Stave,
  StaveNote,
  StaveTie,
  Voice,
} from 'vexflow/bravura';
import { midiToVexKey } from './pitch';
import { buildVoices, durationToken, type MeasureSlot } from './quantize';
import type { Score, TimeSignature } from './types';

export interface StaffView {
  setScore(score: Score): void;
  setActiveTime(time: number): void;
  resize(): void;
}

interface DrawnNote {
  slot: MeasureSlot;
  note: StaveNote;
  voice: number;
}

/** Upper voice stems up. The lower voice, used for a drone, stems down. */
const STEM_UP = 1;
const STEM_DOWN = -1;

/**
 * Draws `Score` with current VexFlow. One voice is a melody. A second voice
 * holds notes that overlap it.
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
  const measures = buildVoices(score);
  const active: string[] = [];
  for (let measure = 0; measure < measures.length; measure++) {
    const voices = measures[measure];
    for (let voice = 0; voice < voices.length; voice++) {
      const slots = voices[voice];
      for (let index = 0; index < slots.length; index++) {
        const slot = slots[index];
        if (slot.kind === 'note' && time >= slot.startSec && time < slot.endSec) active.push(`${measure}:${voice}:${index}`);
      }
    }
  }
  return active.join('|');
}

function renderScore(container: HTMLElement, score: Score, activeTime: number): void {
  const measures = buildVoices(score);
  const available = Math.max(320, container.clientWidth || 720);
  const perRow = available >= 980 ? 2 : 1;
  const gap = 18;
  const staveWidth = Math.floor((available - gap * (perRow - 1)) / perRow);
  const twoVoices = measures.some((voices) => voices.length > 1);
  const rowHeight = twoVoices ? 230 : 188;
  const rows = Math.ceil(measures.length / perRow);
  const height = rows * rowHeight + 8;

  const renderer = new Renderer(container as HTMLDivElement, Renderer.Backends.SVG);
  renderer.resize(available, height);
  const context = renderer.getContext();
  const drawn: DrawnNote[] = [];

  measures.forEach((voiceSlots, measureIndex) => {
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

    const voices = voiceSlots.map((slots, voiceIndex) => {
      const tickables = slots.map((slot) => {
        const note = makeNote(slot, score.keySignature, voiceSlots.length > 1 ? voiceIndex : -1);
        if (slot.kind === 'note' && activeTime >= slot.startSec && activeTime < slot.endSec) {
          note.setStyle({ fillStyle: '#9a3412', strokeStyle: '#9a3412' });
        }
        drawn.push({ slot, note, voice: voiceIndex });
        return note;
      });
      const voice = new Voice({
        numBeats: score.timeSignature.beats,
        beatValue: score.timeSignature.beatValue,
      });
      voice.addTickables(tickables);
      return { voice, tickables };
    });

    const voiceList = voices.map((item) => item.voice);
    Accidental.applyAccidentals(voiceList, score.keySignature);
    const beams = voices.flatMap((item) =>
      Beam.generateBeams(item.tickables, {
        groups: beamGroups(score.timeSignature),
        maintainStemDirections: voiceSlots.length > 1,
      }),
    );
    const noteWidth = Math.max(48, stave.getNoteEndX() - stave.getNoteStartX() - 10);
    new Formatter().joinVoices(voiceList).format(voiceList, noteWidth);
    for (const voice of voiceList) voice.draw(context, stave);
    for (const beam of beams) beam.setContext(context).draw();
  });

  for (let i = 0; i < drawn.length; i++) {
    const current = drawn[i];
    if (!current.slot.tieToNext) continue;
    const next = drawn.slice(i + 1).find((item) => item.voice === current.voice && item.slot.kind === 'note');
    if (!next) continue;
    const sameSystem = Math.abs((current.note.getStave()?.getY() ?? 0) - (next.note.getStave()?.getY() ?? 0)) < 24;
    if (!sameSystem) continue;
    new StaveTie({ firstNote: current.note, lastNote: next.note }).setContext(context).draw();
  }
}

function makeNote(slot: MeasureSlot, keySignature: string, voiceIndex: number): StaveNote {
  const rest = slot.kind === 'rest';
  const token = durationToken(slot.sixteenths, rest);
  const note = new StaveNote({
    keys: rest ? ['b/4'] : slot.pitches.map((midi) => midiToVexKey(midi, keySignature)),
    duration: token,
    clef: 'treble',
    autoStem: rest || voiceIndex < 0,
    stemDirection: rest || voiceIndex < 0 ? undefined : voiceIndex === 0 ? STEM_UP : STEM_DOWN,
  });
  if (token.includes('d')) Dot.buildAndAttach([note], { all: true });
  return note;
}

function beamGroups(time: TimeSignature): Fraction[] | undefined {
  if (time.beats === 6 && time.beatValue === 8) return [new Fraction(3, 8), new Fraction(3, 8)];
  if (time.beats === 3 && time.beatValue === 4) return [new Fraction(1, 4), new Fraction(1, 4), new Fraction(1, 4)];
  if (time.beats === 2 && time.beatValue === 4) return [new Fraction(1, 4), new Fraction(1, 4)];
  return [new Fraction(1, 4), new Fraction(1, 4), new Fraction(1, 4), new Fraction(1, 4)];
}
