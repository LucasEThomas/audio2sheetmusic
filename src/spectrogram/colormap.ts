import { yToMidi, type TimePitchViewport } from './scale';

const STOPS: ReadonlyArray<readonly [number, number, number, number]> = [
  [0, 16, 12, 20],
  [0.18, 58, 22, 86],
  [0.4, 148, 36, 86],
  [0.62, 214, 84, 48],
  [0.82, 244, 176, 64],
  [1, 255, 246, 230],
];

const LUT = buildLut();

/** Black piano-roll keys are the semitones that use accidentals in C. */
function isBlackKey(midi: number): boolean {
  const pc = ((Math.round(midi) % 12) + 12) % 12;
  return pc === 1 || pc === 3 || pc === 6 || pc === 8 || pc === 10;
}

export function colorize(levels: Uint8Array, viewport: TimePitchViewport): Uint8ClampedArray {
  const { width, height } = viewport;
  const out = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    const black = isBlackKey(yToMidi(viewport, y + 0.5));
    for (let x = 0; x < width; x++) {
      const level = levels[y * width + x] ?? 0;
      const offset = (y * width + x) * 4;
      if (level < 8) {
        out[offset] = black ? 8 : 16;
        out[offset + 1] = black ? 6 : 12;
        out[offset + 2] = black ? 12 : 20;
      } else {
        const color = LUT[level] ?? LUT[255];
        out[offset] = color[0];
        out[offset + 1] = color[1];
        out[offset + 2] = color[2];
      }
      out[offset + 3] = 255;
    }
  }
  return out;
}

function buildLut(): Array<[number, number, number]> {
  const lut: Array<[number, number, number]> = [];
  for (let i = 0; i < 256; i++) {
    const t = i / 255;
    let left = STOPS[0];
    let right = STOPS[STOPS.length - 1];
    for (let s = 0; s < STOPS.length - 1; s++) {
      if (t >= STOPS[s][0] && t <= STOPS[s + 1][0]) {
        left = STOPS[s];
        right = STOPS[s + 1];
        break;
      }
    }
    const span = right[0] - left[0] || 1;
    const mix = (t - left[0]) / span;
    lut.push([
      Math.round(left[1] + (right[1] - left[1]) * mix),
      Math.round(left[2] + (right[2] - left[2]) * mix),
      Math.round(left[3] + (right[3] - left[3]) * mix),
    ]);
  }
  return lut;
}
