import {
  Accidental,
  Annotation,
  AnnotationVerticalJustify,
  BarlineType,
  Beam,
  Dot,
  Formatter,
  Fraction,
  Renderer,
  Stave,
  StaveNote,
  StaveTie,
  Tuplet,
  Voice,
} from 'vexflow/bravura';
import { midiToNoteName, midiToVexKey } from './pitch';
import { buildVoices, durationToken, type MeasureSlot } from './quantize';
import type { Score, TimeSignature } from './types';

export interface StaffView {
  setScore(score: Score): void;
  showMessage(text: string, kind?: 'wait' | 'error'): void;
  setActiveTime(time: number): void;
  resize(): void;
  setNoteLabels(show: boolean): void;
}

/** Scientific pitch names drawn on the staff. The lower voice sits above the note. */
export function noteAnnotations(pitches: readonly number[], voiceIndex: number): Array<{ text: string; above: boolean }> {
  const above = voiceIndex === 1;
  return pitches.map((pitch) => ({ text: midiToNoteName(pitch), above }));
}

interface DrawnNote {
  slot: MeasureSlot;
  note: StaveNote;
  voice: number;
  rowTop: number;
  element?: SVGElement;
}

/** Upper voice stems up. The lower voice, used for a drone, stems down. */
const STEM_UP = 1;
const STEM_DOWN = -1;
const ACTIVE_COLOR = '#9a3412';

/**
 * Draws `Score` with current VexFlow. One voice is a melody. A second voice
 * holds notes that overlap it. Playback recolors the active note and scrolls
 * its system into view without rebuilding the SVG.
 */
export function createStaff(container: HTMLElement): StaffView {
  let score: Score | null = null;
  let showLabels = true;
  let activeTime = -1;
  let activeKey = '';
  let lastWidth = 0;
  let drawGeneration = 0;
  let drawDone = false;
  let drawn: DrawnNote[] = [];

  const api: StaffView = {
    setScore(next) {
      score = next;
      draw();
    },
    showMessage(text, kind = 'wait') {
      drawGeneration += 1;
      drawDone = false;
      drawn = [];
      score = null;
      activeKey = '';
      container.replaceChildren();
      const paragraph = document.createElement('p');
      paragraph.className = kind === 'error' ? 'staff-error' : 'staff-wait';
      paragraph.textContent = text;
      container.append(paragraph);
      container.dataset.state = kind === 'error' ? 'error' : 'empty';
      container.dataset.ready = '1';
    },
    setActiveTime(time) {
      activeTime = time;
      if (!drawDone || !score) return;
      const key = activeKeyFromDrawn(time);
      if (key === activeKey) return;
      activeKey = key;
      applyHighlight();
      scrollToActive();
    },
    resize() {
      const width = container.clientWidth;
      if (!score || Math.abs(width - lastWidth) < 8) return;
      draw();
    },
    setNoteLabels(show) {
      if (showLabels === show) return;
      showLabels = show;
      container.dataset.labels = show ? 'on' : 'off';
      if (score) draw();
    },
  };

  function draw(): void {
    if (!score) return;
    const generation = ++drawGeneration;
    const current = score;
    drawDone = false;
    drawn = [];
    activeKey = '';
    lastWidth = container.clientWidth;
    container.dataset.ready = '0';
    container.dataset.state = 'drawing';
    container.replaceChildren();
    const started = performance.now();
    let measures;
    try {
      measures = buildVoices(current);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Could not draw the staff.';
      api.showMessage(message, 'error');
      return;
    }

    const available = Math.max(320, container.clientWidth || 720);
    const perRow = available >= 980 ? 2 : 1;
    const gap = 18;
    const staveWidth = Math.floor((available - gap * (perRow - 1)) / perRow);
    const twoVoices = measures.some((voices) => voices.length > 1);
    const rowHeight = (twoVoices ? 246 : 196) + (showLabels ? 36 : 0);
    container.dataset.labels = showLabels ? 'on' : 'off';
    const rows = Math.ceil(measures.length / perRow);
    const height = rows * rowHeight + 8;
    const renderer = new Renderer(container as HTMLDivElement, Renderer.Backends.SVG);
    renderer.resize(available, height);
    const context = renderer.getContext();
    const chunk = rows > 6 ? 2 : measures.length;
    const layout = { context, current, perRow, gap, staveWidth, rowHeight, measureCount: measures.length };

    const finish = () => {
      if (generation !== drawGeneration) return;
      drawTies(context);
      const domNotes = [...container.querySelectorAll<SVGElement>('.vf-stavenote')];
      drawn.forEach((item, index) => {
        item.element = domNotes[index] ?? item.note.getSVGElement();
      });
      drawDone = true;
      container.dataset.state = 'ready';
      container.dataset.ready = '1';
      container.dataset.drawMs = String(Math.round(performance.now() - started));
      activeKey = activeKeyFromDrawn(activeTime);
      applyHighlight();
      scrollToActive();
    };

    const drawFrom = (measureIndex: number) => {
      if (generation !== drawGeneration) return;
      const end = Math.min(measures.length, measureIndex + chunk);
      try {
        for (let index = measureIndex; index < end; index++) {
          drawMeasure(measures[index] ?? [], index, layout);
        }
      } catch (error) {
        const message = error instanceof Error ? error.message : 'Could not draw the staff.';
        api.showMessage(message, 'error');
        return;
      }
      if (end < measures.length) {
        requestAnimationFrame(() => drawFrom(end));
        return;
      }
      finish();
    };
    drawFrom(0);
  }

  function drawMeasure(
    voiceSlots: MeasureSlot[][],
    measureIndex: number,
    layout: {
      context: ReturnType<Renderer['getContext']>;
      current: Score;
      perRow: number;
      gap: number;
      staveWidth: number;
      rowHeight: number;
      measureCount: number;
    },
  ): void {
    const row = Math.floor(measureIndex / layout.perRow);
    const column = measureIndex % layout.perRow;
    const x = column * (layout.staveWidth + layout.gap);
    const y = 24 + row * layout.rowHeight;
    const stave = new Stave(x, y, layout.staveWidth);
    if (column === 0) {
      stave.addClef('treble').addKeySignature(layout.current.keySignature);
    } else {
      stave.setBegBarType(BarlineType.NONE);
    }
    if (measureIndex === 0) {
      stave.addTimeSignature(`${layout.current.timeSignature.beats}/${layout.current.timeSignature.beatValue}`);
    }
    if (measureIndex === layout.measureCount - 1) stave.setEndBarType(BarlineType.END);
    stave.setContext(layout.context).draw();

    const voices = voiceSlots.map((slots, voiceIndex) => {
      let continued = false;
      const tickables = slots.map((slot) => {
        const note = makeNote(
          slot,
          layout.current.keySignature,
          voiceSlots.length > 1 ? voiceIndex : -1,
          showLabels && !continued,
        );
        continued = slot.kind === 'note' && slot.tieToNext;
        drawn.push({ slot, note, voice: voiceIndex, rowTop: y });
        return note;
      });
      attachTuplets(slots, tickables);
      const voice = new Voice({
        numBeats: layout.current.timeSignature.beats,
        beatValue: layout.current.timeSignature.beatValue,
      });
      voice.addTickables(tickables);
      return { voice, tickables };
    });

    const voiceList = voices.map((item) => item.voice);
    Accidental.applyAccidentals(voiceList, layout.current.keySignature);
    const beams = voices.flatMap((item) =>
      Beam.generateBeams(item.tickables, {
        groups: beamGroups(layout.current.timeSignature),
        maintainStemDirections: voiceSlots.length > 1,
      }),
    );
    const noteWidth = Math.max(48, stave.getNoteEndX() - stave.getNoteStartX() - 10);
    new Formatter().joinVoices(voiceList).format(voiceList, noteWidth);
    for (const voice of voiceList) voice.draw(layout.context, stave);
    for (const beam of beams) beam.setContext(layout.context).draw();
  }

  function drawTies(context: ReturnType<Renderer['getContext']>): void {
    for (let i = 0; i < drawn.length; i++) {
      const current = drawn[i];
      if (!current?.slot.tieToNext) continue;
      const next = drawn.slice(i + 1).find((item) => item.voice === current.voice && item.slot.kind === 'note');
      if (!next) continue;
      const sameSystem = Math.abs(current.rowTop - next.rowTop) < 24;
      if (!sameSystem) continue;
      new StaveTie({ firstNote: current.note, lastNote: next.note }).setContext(context).draw();
    }
  }

  function applyHighlight(): void {
    for (const item of drawn) {
      const element = item.element;
      if (!element || item.slot.kind !== 'note') continue;
      const on = activeTime >= item.slot.startSec && activeTime < item.slot.endSec;
      paintElement(element, on);
    }
  }

  function paintElement(element: SVGElement, on: boolean): void {
    const shapes = element.querySelectorAll<SVGElement>('.vf-notehead, .vf-stem, .vf-flag, path, rect');
    const targets: SVGElement[] = [element, ...shapes];
    for (const node of targets) {
      node.style.setProperty('fill', on ? ACTIVE_COLOR : '');
      node.style.setProperty('stroke', on ? ACTIVE_COLOR : '');
      if (on) node.dataset.hot = '1';
      else delete node.dataset.hot;
    }
  }

  function scrollToActive(): void {
    let top = -1;
    for (const item of drawn) {
      if (activeTime >= item.slot.startSec && activeTime < item.slot.endSec) top = item.rowTop;
    }
    if (top < 0) return;
    const viewTop = container.scrollTop;
    const viewBottom = viewTop + container.clientHeight;
    if (top < viewTop + 4 || top + 120 > viewBottom) {
      container.scrollTop = Math.max(0, top - 16);
    }
  }

  function activeKeyFromDrawn(time: number): string {
    const active: string[] = [];
    for (const item of drawn) {
      if (item.slot.kind === 'note' && time >= item.slot.startSec && time < item.slot.endSec) {
        active.push(`${item.rowTop}:${item.voice}:${item.slot.startSec}`);
      }
    }
    return active.join('|');
  }

  return api;
}

function makeNote(slot: MeasureSlot, keySignature: string, voiceIndex: number, showLabels: boolean): StaveNote {
  const rest = slot.kind === 'rest';
  const token = durationToken(slot.units, rest);
  const note = new StaveNote({
    keys: rest ? ['b/4'] : slot.pitches.map((midi) => midiToVexKey(midi, keySignature)),
    duration: token,
    clef: 'treble',
    autoStem: rest || voiceIndex < 0,
    stemDirection: rest || voiceIndex < 0 ? undefined : voiceIndex === 0 ? STEM_UP : STEM_DOWN,
  });
  if (token.includes('d')) Dot.buildAndAttach([note], { all: true });
  if (showLabels && !rest) {
    for (const [index, label] of noteAnnotations(slot.pitches, voiceIndex).entries()) {
      const annotation = new Annotation(label.text);
      annotation.setFont('Academico', 11, 'normal');
      annotation.setVerticalJustification(label.above ? AnnotationVerticalJustify.TOP : AnnotationVerticalJustify.BOTTOM);
      note.addModifier(annotation, index);
    }
  }
  return note;
}

function attachTuplets(slots: MeasureSlot[], tickables: StaveNote[]): void {
  const groups = new Map<number, StaveNote[]>();
  slots.forEach((slot, index) => {
    const mark = slot.tuplet;
    const note = tickables[index];
    if (!mark || !note || slot.kind !== 'note') return;
    const group = groups.get(mark.group) ?? [];
    group.push(note);
    groups.set(mark.group, group);
  });
  for (const notes of groups.values()) {
    if (notes.length < 2) continue;
    new Tuplet(notes, { numNotes: notes.length, notesOccupied: 2 });
  }
}

function beamGroups(time: TimeSignature): Fraction[] | undefined {
  if (time.beats === 6 && time.beatValue === 8) return [new Fraction(3, 8), new Fraction(3, 8)];
  if (time.beats === 3 && time.beatValue === 4) return [new Fraction(1, 4), new Fraction(1, 4), new Fraction(1, 4)];
  if (time.beats === 2 && time.beatValue === 4) return [new Fraction(1, 4), new Fraction(1, 4)];
  return [new Fraction(1, 4), new Fraction(1, 4), new Fraction(1, 4), new Fraction(1, 4)];
}
