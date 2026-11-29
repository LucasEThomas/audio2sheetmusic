/**
 * Interchange format for later milestones.
 * A transcriber returns `NoteEvent[]`. The editor will mutate the same list.
 * A chord (a fiddle double-stop, for example) is one event with several MIDI pitches.
 */
export interface NoteEvent {
  id: string;
  /** MIDI note numbers sounding together, low to high. */
  pitches: number[];
  /** Seconds from the start of the audio. */
  start: number;
  /** Seconds. */
  duration: number;
}

export interface TimeSignature {
  beats: number;
  /** Lower number of the time signature, e.g. 4 in 4/4. */
  beatValue: number;
}

export interface Score {
  notes: NoteEvent[];
  /** Quarter-notes per minute. The quantization milestone can replace the grid this implies. */
  bpm: number;
  timeSignature: TimeSignature;
  /** VexFlow key name, e.g. "D" or "Bb". */
  keySignature: string;
}
