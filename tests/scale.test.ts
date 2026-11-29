import { describe, expect, it } from 'vitest';
import { freqToMidi, midiToFreq, midiToY, timeToX, xToTime, yToFreq, yToMidi, type TimePitchViewport } from '../src/spectrogram/scale';

const viewport: TimePitchViewport = {
  timeStart: 0,
  timeEnd: 9,
  minMidi: 53,
  maxMidi: 108,
  width: 900,
  height: 440,
};

describe('pitch and time scale', () => {
  it('maps A4 to 440 Hz and back', () => {
    expect(midiToFreq(69)).toBeCloseTo(440, 6);
    expect(freqToMidi(440)).toBeCloseTo(69, 6);
    expect(midiToFreq(57)).toBeCloseTo(220, 6);
  });

  it('round-trips time and pitch through pixels', () => {
    for (const time of [0, 1.25, 4.5, 9]) {
      expect(xToTime(viewport, timeToX(viewport, time))).toBeCloseTo(time, 6);
    }
    for (const midi of [53, 69, 76, 108]) {
      expect(yToMidi(viewport, midiToY(viewport, midi))).toBeCloseTo(midi, 6);
      expect(yToFreq(viewport, midiToY(viewport, midi))).toBeCloseTo(midiToFreq(midi), 4);
    }
  });

  it('puts higher pitches toward the top and the start of the file at the left', () => {
    expect(timeToX(viewport, 0)).toBe(0);
    expect(timeToX(viewport, 9)).toBe(900);
    expect(midiToY(viewport, 108)).toBe(0);
    expect(midiToY(viewport, 53)).toBe(440);
    expect(midiToY(viewport, 81)).toBeLessThan(midiToY(viewport, 55));
  });
});
