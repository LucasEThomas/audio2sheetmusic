/** Basic Pitch was trained on mono audio at this rate. */
export const MODEL_SAMPLE_RATE = 22050;

/** Model frames advance by 256 samples, so the note matrix is about 86 rows per second. */
export const ANNOTATIONS_FPS = Math.floor(MODEL_SAMPLE_RATE / 256);

export interface DecodeOptions {
  /** Onset activation required to start a note. Higher is stricter. */
  onsetThreshold: number;
  /** Frame activation required to keep a note sounding. */
  frameThreshold: number;
  /** Notes shorter than this are dropped. */
  minNoteLengthMs: number;
  /**
   * When true, sustained frame energy can become a note even without an onset peak.
   * This matches the Basic Pitch default. Tests can turn it off.
   */
  melodiaTrick?: boolean;
  /** When true, large jumps in the frame matrix count as onsets. Basic Pitch's default. */
  inferOnsets?: boolean;
}

export const DEFAULT_DECODE: DecodeOptions = {
  onsetThreshold: 0.5,
  frameThreshold: 0.3,
  minNoteLengthMs: 128,
};

export interface ModelMatrices {
  frames: Float32Array;
  onsets: Float32Array;
  frameCount: number;
  bins: number;
}
