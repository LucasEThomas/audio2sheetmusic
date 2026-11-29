/**
 * Interchange format between transcription, editing, and the staff.
 * A chord (a fiddle double-stop, for example) is one event with several MIDI pitches.
 * The spectrogram editor keeps one pitch per event and groups them into chords
 * only when drawing the staff.
 */
export interface NoteEvent {
  id: string;
  /** MIDI note numbers sounding together, low to high. */
  pitches: number[];
  /** Seconds from the start of the audio. */
  start: number;
  /** Seconds. */
  duration: number;
  /** Mean model activation, 0–1, when the note came from the transcriber. */
  confidence?: number;
  /** 0–1. Basic Pitch's amplitude is the velocity it would write into MIDI. */
  velocity?: number;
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
