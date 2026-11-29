import { formatTime } from '../format';
import { midiToNoteName, OPEN_STRINGS } from '../notation/pitch';
import { MIN_NOTE_SECONDS } from '../transcribe/edit';
import { colorize } from './colormap';
import {
  freqToY,
  midiToY,
  timeToX,
  xToTime,
  yToFreq,
  yToMidi,
  type TimePitchViewport,
} from './scale';

export interface HoverInfo {
  time: number;
  midi: number;
  frequency: number;
  noteId?: string;
}

/** The mapping a click-editor should use. Coordinates are CSS pixels in the spectrogram. */
export interface SpectrogramMapping {
  viewport: TimePitchViewport;
  timeToX(time: number): number;
  xToTime(x: number): number;
  midiToY(midi: number): number;
  yToMidi(y: number): number;
  freqToY(frequency: number): number;
  yToFreq(y: number): number;
}

export interface SpectrogramNote {
  id: string;
  pitch: number;
  start: number;
  duration: number;
  confidence?: number;
}

export interface NoteEdit {
  type: 'move' | 'resize-start' | 'resize-end' | 'add';
  id: string | null;
  start: number;
  duration: number;
  pitch: number;
}

export interface SpectrogramView {
  setViewport(viewport: TimePitchViewport): void;
  setLevels(levels: Uint8Array): void;
  setPlayhead(time: number, follow: boolean): void;
  setNotes(notes: SpectrogramNote[], selectedId: string | null): void;
  setDefaultDuration(seconds: number): void;
  mapping(): SpectrogramMapping | null;
  onSeek: ((time: number) => void) | null;
  onHover: ((info: HoverInfo | null) => void) | null;
  onSelect: ((id: string | null) => void) | null;
  onEdit: ((edit: NoteEdit, phase: 'start' | 'preview' | 'commit' | 'cancel') => void) | null;
}

export interface SpectrogramElements {
  axis: HTMLElement;
  scroll: HTMLElement;
  stage: HTMLElement;
  canvases: HTMLElement;
  bitmap: HTMLCanvasElement;
  overlay: HTMLCanvasElement;
  ruler: HTMLElement;
}

const EDGE_PX = 7;
const DRAG_PX = 3;

export function createSpectrogram(elements: SpectrogramElements): SpectrogramView {
  const { axis, scroll, stage, canvases, bitmap, overlay, ruler } = elements;
  let viewport: TimePitchViewport | null = null;
  let levels: Uint8Array | null = null;
  let playhead = 0;
  let hover: { x: number; y: number } | null = null;
  let notes: SpectrogramNote[] = [];
  let selectedId: string | null = null;
  let defaultDuration = 0.25;
  let drag: Drag | null = null;

  const view: SpectrogramView = {
    onSeek: null,
    onHover: null,
    onSelect: null,
    onEdit: null,
    setViewport(next) {
      viewport = next;
      levels = null;
      hover = null;
      playhead = 0;
      notes = [];
      selectedId = null;
      drag = null;
      layout();
      drawBitmap();
      drawOverlay();
      view.onHover?.(null);
    },
    setLevels(next) {
      levels = next;
      drawBitmap();
    },
    setPlayhead(time, follow) {
      playhead = time;
      drawOverlay();
      if (follow && viewport) followPlayhead(time);
    },
    setNotes(next, selected) {
      notes = next;
      selectedId = selected;
      drawOverlay();
    },
    setDefaultDuration(seconds) {
      defaultDuration = Math.max(MIN_NOTE_SECONDS, seconds);
    },
    mapping() {
      if (!viewport) return null;
      const current = viewport;
      return {
        viewport: current,
        timeToX: (time) => timeToX(current, time),
        xToTime: (x) => xToTime(current, x),
        midiToY: (midi) => midiToY(current, midi),
        yToMidi: (y) => yToMidi(current, y),
        freqToY: (frequency) => freqToY(current, frequency),
        yToFreq: (y) => yToFreq(current, y),
      };
    },
  };

  canvases.addEventListener('pointerdown', (event) => {
    if (!viewport || event.button !== 0) return;
    canvases.setPointerCapture(event.pointerId);
    const point = localPoint(event, canvases);
    const hit = hitTest(point.x, point.y);
    if (hit) {
      const note = notes.find((item) => item.id === hit.id);
      if (!note) return;
      drag = {
        kind: hit.edge === 'start' ? 'resize-start' : hit.edge === 'end' ? 'resize-end' : 'move',
        id: note.id,
        originStart: note.start,
        originDuration: note.duration,
        originPitch: note.pitch,
        pointerTime: point.time,
        originX: point.x,
        originY: point.y,
        moved: false,
      };
      selectedId = note.id;
      view.onSelect?.(note.id);
      view.onEdit?.(
        { type: 'move', id: note.id, start: note.start, duration: note.duration, pitch: note.pitch },
        'start',
      );
    } else {
      const pitch = Math.round(point.midi);
      drag = {
        kind: 'add',
        id: null,
        originStart: point.time,
        originDuration: defaultDuration,
        originPitch: pitch,
        pointerTime: point.time,
        originX: point.x,
        originY: point.y,
        moved: false,
      };
      view.onSelect?.(null);
      view.onEdit?.({ type: 'add', id: null, start: point.time, duration: 0, pitch }, 'start');
    }
    hover = { x: point.x, y: point.y };
    reportHover(point);
    drawOverlay();
  });

  canvases.addEventListener('pointermove', (event) => {
    if (!viewport) return;
    const point = localPoint(event, canvases);
    hover = { x: point.x, y: point.y };
    if (drag) {
      const distance = Math.hypot(point.x - drag.originX, point.y - drag.originY);
      if (distance >= DRAG_PX) drag.moved = true;
      if (drag.moved) view.onEdit?.(editFromPointer(drag, point), 'preview');
    }
    const edge = drag ? null : hitTest(point.x, point.y)?.edge ?? null;
    canvases.style.cursor = cursorFor(drag, edge);
    reportHover(point);
    drawOverlay();
  });

  const endDrag = (event: PointerEvent) => {
    if (!viewport || !drag) return;
    const point = localPoint(event, canvases);
    const current = drag;
    drag = null;
    if (current.kind === 'add') {
      const moved = current.moved;
      const start = moved ? Math.min(current.originStart, point.time) : current.originStart;
      const duration = moved ? Math.max(MIN_NOTE_SECONDS, Math.abs(point.time - current.originStart)) : defaultDuration;
      view.onEdit?.(
        { type: 'add', id: null, start, duration, pitch: current.originPitch },
        'commit',
      );
    } else if (current.moved) {
      view.onEdit?.(editFromPointer(current, point), 'commit');
    } else {
      view.onEdit?.(
        {
          type: 'move',
          id: current.id,
          start: current.originStart,
          duration: current.originDuration,
          pitch: current.originPitch,
        },
        'cancel',
      );
    }
    canvases.style.cursor = cursorFor(null, hitTest(point.x, point.y)?.edge ?? null);
    drawOverlay();
  };
  canvases.addEventListener('pointerup', endDrag);
  canvases.addEventListener('pointercancel', () => {
    if (!drag) return;
    const current = drag;
    drag = null;
    view.onEdit?.(
      {
        type: current.kind === 'add' ? 'add' : 'move',
        id: current.id,
        start: current.originStart,
        duration: current.originDuration,
        pitch: current.originPitch,
      },
      'cancel',
    );
    drawOverlay();
  });
  canvases.addEventListener('pointerleave', () => {
    if (drag) return;
    hover = null;
    view.onHover?.(null);
    canvases.style.cursor = 'crosshair';
    drawOverlay();
  });

  ruler.addEventListener('pointerdown', (event) => {
    if (!viewport || event.button !== 0) return;
    ruler.setPointerCapture(event.pointerId);
    seekFromRuler(event);
  });
  ruler.addEventListener('pointermove', (event) => {
    if (!viewport || !ruler.hasPointerCapture(event.pointerId)) return;
    seekFromRuler(event);
  });

  return view;

  function seekFromRuler(event: PointerEvent): void {
    if (!viewport) return;
    const rect = ruler.getBoundingClientRect();
    const x = clamp(event.clientX - rect.left, 0, viewport.width);
    view.onSeek?.(xToTime(viewport, x));
  }

  function reportHover(point: LocalPoint): void {
    const hit = drag ? null : hitTest(point.x, point.y);
    view.onHover?.({
      time: point.time,
      midi: point.midi,
      frequency: point.frequency,
      noteId: hit?.id,
    });
  }

  function layout(): void {
    if (!viewport) return;
    axis.style.height = `${viewport.height}px`;
    canvases.style.width = `${viewport.width}px`;
    canvases.style.height = `${viewport.height}px`;
    stage.style.width = `${viewport.width}px`;
    fillAxis();
    fillRuler();
  }

  function fillAxis(): void {
    if (!viewport) return;
    axis.replaceChildren();
    const labels: Array<{ midi: number; label: string; open: boolean }> = [];
    for (const open of OPEN_STRINGS) {
      if (open.midi >= viewport.minMidi && open.midi <= viewport.maxMidi) {
        labels.push({ midi: open.midi, label: open.label, open: true });
      }
    }
    const firstC = Math.ceil(viewport.minMidi / 12) * 12;
    for (let midi = firstC; midi <= viewport.maxMidi; midi += 12) {
      const crowded = OPEN_STRINGS.some((open) => Math.abs(open.midi - midi) < 3);
      if (!crowded) labels.push({ midi, label: midiToNoteName(midi), open: false });
    }
    for (const item of labels) {
      const mark = document.createElement('span');
      const y = clamp(midiToY(viewport, item.midi), 8, viewport.height - 8);
      mark.style.top = `${y}px`;
      mark.textContent = item.label;
      if (item.open) mark.className = 'open';
      axis.appendChild(mark);
    }
  }

  function fillRuler(): void {
    if (!viewport) return;
    ruler.style.width = `${viewport.width}px`;
    ruler.replaceChildren();
    const span = viewport.timeEnd - viewport.timeStart;
    const pixelsPerSecond = viewport.width / Math.max(span, 0.001);
    const step = pixelsPerSecond >= 80 ? 1 : pixelsPerSecond >= 40 ? 2 : 5;
    for (let time = 0; time <= span + 1e-6; time += step) {
      const mark = document.createElement('span');
      mark.style.left = `${timeToX(viewport, viewport.timeStart + time)}px`;
      mark.textContent = formatTime(time, 0);
      ruler.appendChild(mark);
    }
  }

  function drawBitmap(): void {
    if (!viewport) return;
    const dpr = deviceScale();
    const pixelWidth = Math.floor(viewport.width * dpr);
    const pixelHeight = Math.floor(viewport.height * dpr);
    bitmap.width = pixelWidth;
    bitmap.height = pixelHeight;
    bitmap.style.width = `${viewport.width}px`;
    bitmap.style.height = `${viewport.height}px`;
    const ctx = bitmap.getContext('2d');
    if (!ctx) return;
    ctx.fillStyle = '#100e0c';
    ctx.fillRect(0, 0, pixelWidth, pixelHeight);
    if (!levels || levels.length !== viewport.width * viewport.height) {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.fillStyle = '#b7aea3';
      ctx.font = '14px sans-serif';
      ctx.fillText('Computing spectrogram…', 16, 28);
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      return;
    }
    const colors = copyPixels(colorize(levels, viewport));
    if (dpr === 1) {
      ctx.putImageData(new ImageData(colors, viewport.width, viewport.height), 0, 0);
      return;
    }
    const source = document.createElement('canvas');
    source.width = viewport.width;
    source.height = viewport.height;
    source.getContext('2d')?.putImageData(new ImageData(colors, viewport.width, viewport.height), 0, 0);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(source, 0, 0, pixelWidth, pixelHeight);
  }

  function drawOverlay(): void {
    if (!viewport) return;
    const dpr = deviceScale();
    const pixelWidth = Math.floor(viewport.width * dpr);
    const pixelHeight = Math.floor(viewport.height * dpr);
    if (overlay.width !== pixelWidth || overlay.height !== pixelHeight) {
      overlay.width = pixelWidth;
      overlay.height = pixelHeight;
      overlay.style.width = `${viewport.width}px`;
      overlay.style.height = `${viewport.height}px`;
    }
    const ctx = overlay.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, viewport.width, viewport.height);
    for (let midi = Math.ceil(viewport.minMidi); midi <= viewport.maxMidi; midi++) {
      const y = midiToY(viewport, midi);
      const open = OPEN_STRINGS.some((item) => item.midi === midi);
      const octave = midi % 12 === 0;
      ctx.strokeStyle = open ? 'rgba(227, 162, 58, 0.7)' : octave ? 'rgba(255,255,255,0.28)' : 'rgba(255,255,255,0.06)';
      ctx.lineWidth = open ? 1.5 : 1;
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(viewport.width, y);
      ctx.stroke();
    }
    const ordered = [...notes].sort((a, b) => Number(a.id === selectedId) - Number(b.id === selectedId));
    for (const note of ordered) drawNote(ctx, note);
    if (hover && !drag) {
      ctx.strokeStyle = 'rgba(244, 239, 230, 0.35)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(hover.x, 0);
      ctx.lineTo(hover.x, viewport.height);
      ctx.moveTo(0, hover.y);
      ctx.lineTo(viewport.width, hover.y);
      ctx.stroke();
    }
    const x = timeToX(viewport, playhead);
    ctx.strokeStyle = '#ffbf3c';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, viewport.height);
    ctx.stroke();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
  }

  function drawNote(ctx: CanvasRenderingContext2D, note: SpectrogramNote): void {
    if (!viewport) return;
    const rect = noteRect(note);
    const active = playhead >= note.start && playhead < note.start + note.duration;
    const selected = note.id === selectedId;
    const confidence = note.confidence ?? 0.75;
    const alpha = 0.2 + 0.4 * clamp(confidence, 0, 1);
    ctx.fillStyle = active ? 'rgba(255, 191, 60, 0.55)' : `rgba(94, 196, 168, ${alpha})`;
    ctx.strokeStyle = selected ? '#fff7e8' : active ? '#ffbf3c' : 'rgba(214, 244, 232, 0.95)';
    ctx.lineWidth = selected ? 2 : 1;
    ctx.fillRect(rect.x, rect.y + 0.5, rect.w, Math.max(1, rect.h - 1));
    ctx.strokeRect(rect.x + 0.5, rect.y + 1, Math.max(1, rect.w - 1), Math.max(1, rect.h - 2));
  }

  function noteRect(note: SpectrogramNote): { x: number; y: number; w: number; h: number } {
    if (!viewport) return { x: 0, y: 0, w: 0, h: 0 };
    const x = timeToX(viewport, note.start);
    const x2 = timeToX(viewport, note.start + note.duration);
    const y = midiToY(viewport, note.pitch + 0.5);
    const y2 = midiToY(viewport, note.pitch - 0.5);
    return { x, y, w: Math.max(2, x2 - x), h: Math.max(2, y2 - y) };
  }

  function hitTest(x: number, y: number): { id: string; edge: 'start' | 'end' | 'body' } | null {
    if (!viewport) return null;
    const selected = selectedId ? notes.find((note) => note.id === selectedId) : undefined;
    if (selected && inside(noteRect(selected), x, y, 4)) {
      return { id: selected.id, edge: edgeAt(noteRect(selected), x) };
    }
    let best: { id: string; edge: 'start' | 'end' | 'body'; distance: number } | null = null;
    for (const note of notes) {
      const rect = noteRect(note);
      if (!inside(rect, x, y, 4)) continue;
      const distance = Math.abs(y - (rect.y + rect.h / 2));
      if (!best || distance < best.distance) best = { id: note.id, edge: edgeAt(rect, x), distance };
    }
    return best ? { id: best.id, edge: best.edge } : null;
  }

  function followPlayhead(time: number): void {
    if (!viewport) return;
    const x = timeToX(viewport, time);
    const left = scroll.scrollLeft;
    const right = left + scroll.clientWidth;
    if (x < left + 48 || x > right - 56) {
      scroll.scrollLeft = Math.max(0, x - scroll.clientWidth * 0.33);
    }
  }

  function localPoint(event: PointerEvent, element: HTMLElement): LocalPoint {
    if (!viewport) return { x: 0, y: 0, time: 0, midi: 0, frequency: 0 };
    const rect = element.getBoundingClientRect();
    const x = clamp(event.clientX - rect.left, 0, viewport.width);
    const y = clamp(event.clientY - rect.top, 0, viewport.height);
    return {
      x,
      y,
      time: xToTime(viewport, x),
      midi: yToMidi(viewport, y),
      frequency: yToFreq(viewport, y),
    };
  }
}

interface Drag {
  kind: 'move' | 'resize-start' | 'resize-end' | 'add';
  id: string | null;
  originStart: number;
  originDuration: number;
  originPitch: number;
  pointerTime: number;
  originX: number;
  originY: number;
  moved: boolean;
}

interface LocalPoint {
  x: number;
  y: number;
  time: number;
  midi: number;
  frequency: number;
}

function editFromPointer(drag: Drag, point: LocalPoint): NoteEdit {
  if (drag.kind === 'resize-start') {
    return {
      type: 'resize-start',
      id: drag.id,
      start: point.time,
      duration: drag.originDuration,
      pitch: drag.originPitch,
    };
  }
  if (drag.kind === 'resize-end') {
    return {
      type: 'resize-end',
      id: drag.id,
      start: drag.originStart,
      duration: point.time - drag.originStart,
      pitch: drag.originPitch,
    };
  }
  if (drag.kind === 'add') {
    const start = Math.min(drag.originStart, point.time);
    return {
      type: 'add',
      id: null,
      start,
      duration: Math.abs(point.time - drag.originStart),
      pitch: drag.originPitch,
    };
  }
  return {
    type: 'move',
    id: drag.id,
    start: drag.originStart + (point.time - drag.pointerTime),
    duration: drag.originDuration,
    pitch: Math.round(point.midi),
  };
}

function edgeAt(rect: { x: number; w: number }, x: number): 'start' | 'end' | 'body' {
  if (rect.w < 18) return 'body';
  if (x <= rect.x + EDGE_PX) return 'start';
  if (x >= rect.x + rect.w - EDGE_PX) return 'end';
  return 'body';
}

function inside(rect: { x: number; y: number; w: number; h: number }, x: number, y: number, padY: number): boolean {
  return x >= rect.x && x <= rect.x + rect.w && y >= rect.y - padY && y <= rect.y + rect.h + padY;
}

function cursorFor(drag: Drag | null, edge: 'start' | 'end' | 'body' | null): string {
  if (drag?.kind === 'resize-start' || drag?.kind === 'resize-end' || edge === 'start' || edge === 'end') return 'ew-resize';
  if (drag?.kind === 'move') return 'grabbing';
  if (edge === 'body') return 'grab';
  return 'crosshair';
}

function deviceScale(): number {
  return Math.min(window.devicePixelRatio || 1, 2);
}

/** ImageData wants a fresh ArrayBuffer-backed view, not a generic typed-array slice. */
function copyPixels(colors: Uint8ClampedArray): Uint8ClampedArray<ArrayBuffer> {
  const copy = new Uint8ClampedArray(colors.length);
  copy.set(colors);
  return copy;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}
