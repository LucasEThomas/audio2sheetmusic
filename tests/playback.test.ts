import { describe, expect, it } from 'vitest';
import {
  SPEED_PRESETS,
  clampSpeed,
  mixGains,
  scoreTimeAfter,
  soundingFrequency,
  wallDelayFor,
} from '../src/audio/clock';

describe('playback speed and mix', () => {
  it('moves the score clock with the speed and leaves the pitch alone', () => {
    expect(clampSpeed(0.1)).toBe(0.25);
    expect(clampSpeed(2)).toBe(1.5);
    expect(SPEED_PRESETS).toEqual([0.5, 0.75]);

    expect(scoreTimeAfter(1, 2, 0.5)).toBeCloseTo(2, 5);
    expect(scoreTimeAfter(0, 1, 1)).toBeCloseTo(1, 5);
    expect(scoreTimeAfter(0.25, 1, 0.75)).toBeCloseTo(1, 5);

    expect(wallDelayFor(1, 0, 0.5)).toBeCloseTo(2, 5);
    expect(wallDelayFor(1, 0, 1)).toBeCloseTo(1, 5);
    expect(wallDelayFor(1, 0.5, 0.25)).toBeCloseTo(2, 5);

    expect(soundingFrequency(69, 1)).toBeCloseTo(440, 5);
    expect(soundingFrequency(69, 0.5)).toBeCloseTo(440, 5);
    expect(soundingFrequency(69, 1.5)).toBeCloseTo(soundingFrequency(69, 0.25), 5);
  });

  it('balances the recording and the synthesized notes', () => {
    expect(mixGains('audio', 0.5)).toEqual({ audio: 1, notes: 0 });
    expect(mixGains('notes', 0.2)).toEqual({ audio: 0, notes: 1 });
    const both = mixGains('both', 0.5);
    expect(both.audio).toBeCloseTo(both.notes, 5);
    expect(both.audio).toBeGreaterThan(0.7);
    expect(mixGains('both', 0).notes).toBeCloseTo(0, 5);
    expect(mixGains('both', 1).audio).toBeCloseTo(0, 5);
  });
});
