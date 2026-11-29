/**
 * Maps between audio time, musical pitch, and spectrogram pixels.
 * Later click-to-edit should call these functions rather than inventing a second scale.
 * y grows downward; higher pitches are toward y = 0.
 */
export interface TimePitchViewport {
  timeStart: number;
  timeEnd: number;
  minMidi: number;
  maxMidi: number;
  width: number;
  height: number;
}

/**
 * F3 sits just under the violin's open G. C8 is well above the fingerboard,
 * so harmonics of the upper positions stay on screen.
 */
export const FIDDLE_RANGE = { minMidi: 53, maxMidi: 108 } as const;

const PX_PER_SEMITONE = 8;
const TARGET_PX_PER_SECOND = 100;
const MAX_WIDTH = 4096;
const MIN_WIDTH = 640;

export function midiToFreq(midi: number): number {
  return 440 * 2 ** ((midi - 69) / 12);
}

export function freqToMidi(frequency: number): number {
  return 69 + 12 * Math.log2(frequency / 440);
}

export function timeToX(viewport: TimePitchViewport, time: number): number {
  const span = viewport.timeEnd - viewport.timeStart;
  if (span <= 0 || viewport.width <= 0) return 0;
  return ((time - viewport.timeStart) / span) * viewport.width;
}

export function xToTime(viewport: TimePitchViewport, x: number): number {
  const span = viewport.timeEnd - viewport.timeStart;
  if (viewport.width <= 0) return viewport.timeStart;
  return viewport.timeStart + (x / viewport.width) * span;
}

export function midiToY(viewport: TimePitchViewport, midi: number): number {
  const span = viewport.maxMidi - viewport.minMidi;
  if (span <= 0 || viewport.height <= 0) return 0;
  return ((viewport.maxMidi - midi) / span) * viewport.height;
}

export function yToMidi(viewport: TimePitchViewport, y: number): number {
  const span = viewport.maxMidi - viewport.minMidi;
  if (viewport.height <= 0) return viewport.maxMidi;
  return viewport.maxMidi - (y / viewport.height) * span;
}

export function freqToY(viewport: TimePitchViewport, frequency: number): number {
  return midiToY(viewport, freqToMidi(frequency));
}

export function yToFreq(viewport: TimePitchViewport, y: number): number {
  return midiToFreq(yToMidi(viewport, y));
}

export function spectrogramHeight(minMidi = FIDDLE_RANGE.minMidi, maxMidi = FIDDLE_RANGE.maxMidi): number {
  return (maxMidi - minMidi) * PX_PER_SEMITONE;
}

/** Pixel width for a whole-file view. Long files scroll; they are not squeezed into a postage stamp. */
export function spectrogramWidth(duration: number, containerWidth: number): number {
  const safeDuration = Math.max(duration, 0.1);
  const target = Math.round(safeDuration * TARGET_PX_PER_SECOND);
  const floor = Math.max(MIN_WIDTH, Math.min(containerWidth || 960, 1200));
  return Math.max(floor, Math.min(MAX_WIDTH, target));
}

export function makeViewport(duration: number, containerWidth: number): TimePitchViewport {
  return {
    timeStart: 0,
    timeEnd: Math.max(duration, 0.001),
    minMidi: FIDDLE_RANGE.minMidi,
    maxMidi: FIDDLE_RANGE.maxMidi,
    width: spectrogramWidth(duration, containerWidth),
    height: spectrogramHeight(),
  };
}
