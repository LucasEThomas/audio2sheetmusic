const SHARP_NAMES = ['c', 'c#', 'd', 'd#', 'e', 'f', 'f#', 'g', 'g#', 'a', 'a#', 'b'] as const;
const FLAT_NAMES = ['c', 'db', 'd', 'eb', 'e', 'f', 'gb', 'g', 'ab', 'a', 'bb', 'b'] as const;
const DISPLAY_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'] as const;

const FLAT_KEYS = new Set(['F', 'Bb', 'Eb', 'Ab', 'Db', 'Gb', 'Cb']);

/** VexFlow key string, e.g. "f#/5". Spelling follows the key signature. */
export function midiToVexKey(midi: number, keySignature: string): string {
  const pc = ((midi % 12) + 12) % 12;
  const octave = Math.floor(midi / 12) - 1;
  const name = (FLAT_KEYS.has(keySignature) ? FLAT_NAMES : SHARP_NAMES)[pc];
  return `${name}/${octave}`;
}

/** Nearest note name, e.g. "A4". Used by the spectrogram readout. */
export function midiToNoteName(midi: number): string {
  const rounded = Math.round(midi);
  const pc = ((rounded % 12) + 12) % 12;
  const octave = Math.floor(rounded / 12) - 1;
  return `${DISPLAY_NAMES[pc]}${octave}`;
}

export const OPEN_STRINGS = [
  { midi: 55, label: 'G3' },
  { midi: 62, label: 'D4' },
  { midi: 69, label: 'A4' },
  { midi: 76, label: 'E5' },
] as const;
