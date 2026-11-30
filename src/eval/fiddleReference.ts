import type { NotePoint } from './metrics';

/**
 * Reference for a private fiddle clip at `local-samples/short_fiddle_part.mp3`.
 * That file is gitignored and is not part of the site. The eval skips this
 * clip when the file is absent.
 *
 * Derived from the strongest spectral peak between 247 Hz and 950 Hz
 * (4096-point FFT, hop 512 at 22050 Hz, 3-frame median). Segments shorter
 * than 120 ms were dropped, and the same pitch was joined across gaps under
 * 100 ms. One hand correction: the F#5 / G5 alternation from 7.06 s to 7.52 s
 * is a single bowed F#5; the tracker was following vibrato.
 *
 * This is a monophonic line. It is not the model's own output.
 */
export const FIDDLE_REFERENCE: readonly NotePoint[] = [
  { pitch: 76, start: 0.28, duration: 0.39 },
  { pitch: 74, start: 0.77, duration: 0.16 },
  { pitch: 71, start: 1.28, duration: 0.16 },
  { pitch: 64, start: 1.44, duration: 0.19 },
  { pitch: 71, start: 2.02, duration: 0.26 },
  { pitch: 76, start: 2.32, duration: 0.23 },
  { pitch: 74, start: 2.55, duration: 0.19 },
  { pitch: 71, start: 3.07, duration: 0.16 },
  { pitch: 74, start: 3.32, duration: 0.14 },
  { pitch: 69, start: 3.67, duration: 0.21 },
  { pitch: 76, start: 4.57, duration: 0.14 },
  { pitch: 74, start: 4.81, duration: 0.16 },
  { pitch: 71, start: 5.06, duration: 0.16 },
  { pitch: 71, start: 5.34, duration: 0.14 },
  { pitch: 64, start: 5.48, duration: 0.19 },
  { pitch: 78, start: 5.83, duration: 0.16 },
  { pitch: 71, start: 6.06, duration: 0.23 },
  { pitch: 79, start: 6.29, duration: 0.42 },
  { pitch: 78, start: 6.71, duration: 0.21 },
  { pitch: 78, start: 7.06, duration: 0.46 },
  { pitch: 69, start: 7.59, duration: 0.23 },
  { pitch: 79, start: 8.08, duration: 0.19 },
  { pitch: 76, start: 8.36, duration: 0.39 },
];
