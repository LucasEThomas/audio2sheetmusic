import { formatTime } from '../format';
import { midiToNoteName, OPEN_STRINGS } from '../notation/pitch';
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
}

/** The mapping a later click-editor should use. Coordinates are CSS pixels in the spectrogram. */
export interface SpectrogramMapping {
  viewport: TimePitchViewport;
  timeToX(time: number): number;
  xToTime(x: number): number;
  midiToY(midi: number): number;
  yToMidi(y: number): number;
  freqToY(frequency: number): number;
  yToFreq(y: number): number;
}

export interface SpectrogramView {
  setViewport(viewport: TimePitchViewport): void;
  setLevels(levels: Uint8Array): void;
  setPlayhead(time: number, follow: boolean): void;
  mapping(): SpectrogramMapping | null;
  onSeek: ((time: number) => void) | null;
  onHover: ((info: HoverInfo | null) => void) | null;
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

export function createSpectrogram(elements: SpectrogramElements): SpectrogramView {
  const { axis, scroll, stage, canvases, bitmap, overlay, ruler } = elements;
  let viewport: TimePitchViewport | null = null;
  let levels: Uint8Array | null = null;
  let playhead = 0;
  let hover: { x: number; y: number } | null = null;
  let dragging = false;

  const view: SpectrogramView = {
    onSeek: null,
    onHover: null,
    setViewport(next) {
      viewport = next;
      levels = null;
      hover = null;
      playhead = 0;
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
    if (!viewport) return;
    canvases.setPointerCapture(event.pointerId);
    dragging = true;
    pointAt(event, true);
  });
  canvases.addEventListener('pointermove', (event) => {
    if (!viewport) return;
    pointAt(event, dragging);
  });
  const endDrag = () => {
    dragging = false;
  };
  canvases.addEventListener('pointerup', endDrag);
  canvases.addEventListener('pointercancel', endDrag);
  canvases.addEventListener('pointerleave', () => {
    if (dragging) return;
    hover = null;
    view.onHover?.(null);
    drawOverlay();
  });

  return view;

  function pointAt(event: PointerEvent, seek: boolean): void {
    if (!viewport) return;
    const rect = canvases.getBoundingClientRect();
    const x = clamp(event.clientX - rect.left, 0, viewport.width);
    const y = clamp(event.clientY - rect.top, 0, viewport.height);
    hover = { x, y };
    const info: HoverInfo = {
      time: xToTime(viewport, x),
      midi: yToMidi(viewport, y),
      frequency: yToFreq(viewport, y),
    };
    view.onHover?.(info);
    if (seek) view.onSeek?.(info.time);
    drawOverlay();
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
    if (hover) {
      ctx.strokeStyle = 'rgba(244, 239, 230, 0.4)';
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

  function followPlayhead(time: number): void {
    if (!viewport) return;
    const x = timeToX(viewport, time);
    const left = scroll.scrollLeft;
    const right = left + scroll.clientWidth;
    if (x < left + 48 || x > right - 56) {
      scroll.scrollLeft = Math.max(0, x - scroll.clientWidth * 0.33);
    }
  }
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
