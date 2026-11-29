declare module '@spotify/basic-pitch/esm/toMidi.js' {
  export interface BasicPitchNote {
    startFrame: number;
    durationFrames: number;
    pitchMidi: number;
    amplitude: number;
  }

  export interface BasicPitchTimedNote {
    startTimeSeconds: number;
    durationSeconds: number;
    pitchMidi: number;
    amplitude: number;
  }

  export function outputToNotesPoly(
    frames: number[][],
    onsets: number[][],
    onsetThresh?: number,
    frameThresh?: number,
    minNoteLen?: number,
    inferOnsets?: boolean,
    maxFreq?: number | null,
    minFreq?: number | null,
    melodiaTrick?: boolean,
    energyTolerance?: number,
  ): BasicPitchNote[];

  export function noteFramesToTime(notes: BasicPitchNote[]): BasicPitchTimedNote[];
}
