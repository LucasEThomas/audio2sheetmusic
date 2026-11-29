import { describe, expect, it } from 'vitest';
import { fft } from '../src/spectrogram/fft';

describe('fft', () => {
  it('turns an impulse into a flat spectrum', () => {
    const re = new Float32Array(8);
    const im = new Float32Array(8);
    re[0] = 1;
    fft(re, im);
    for (let i = 0; i < re.length; i++) {
      expect(re[i]).toBeCloseTo(1, 5);
      expect(im[i]).toBeCloseTo(0, 5);
    }
  });

  it('peaks at the bin of a bin-centered sine', () => {
    const n = 8192;
    const sampleRate = 44100;
    const bin = 82;
    const frequency = (bin * sampleRate) / n;
    const re = new Float32Array(n);
    const im = new Float32Array(n);
    for (let i = 0; i < n; i++) re[i] = Math.sin((2 * Math.PI * frequency * i) / sampleRate);
    fft(re, im);
    let peak = 0;
    let peakBin = 0;
    for (let i = 1; i < n / 2; i++) {
      const mag = Math.hypot(re[i], im[i]);
      if (mag > peak) {
        peak = mag;
        peakBin = i;
      }
    }
    expect(Math.abs(peakBin - bin)).toBeLessThanOrEqual(1);
  });
});
