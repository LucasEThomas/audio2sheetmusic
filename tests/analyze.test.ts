import { describe, expect, it } from 'vitest';
import { computeSpectrogram } from '../src/spectrogram/analyze';
import { midiToFreq, yToMidi, type TimePitchViewport } from '../src/spectrogram/scale';

function sine(frequency: number, seconds = 1, sampleRate = 44100): Float32Array {
  const samples = new Float32Array(Math.floor(sampleRate * seconds));
  for (let i = 0; i < samples.length; i++) {
    samples[i] = Math.sin((2 * Math.PI * frequency * i) / sampleRate);
  }
  return samples;
}

function viewportFor(duration: number): TimePitchViewport {
  return { timeStart: 0, timeEnd: duration, minMidi: 53, maxMidi: 108, width: 120, height: 440 };
}

function loudestMidi(levels: Uint8Array, viewport: TimePitchViewport): number {
  let bestY = 0;
  let best = -1;
  for (let y = 0; y < viewport.height; y++) {
    let sum = 0;
    for (let x = 0; x < viewport.width; x++) sum += levels[y * viewport.width + x];
    if (sum > best) {
      best = sum;
      bestY = y;
    }
  }
  return yToMidi(viewport, bestY + 0.5);
}

describe('offline spectrogram', () => {
  it('places a pure tone on its MIDI row', () => {
    const duration = 1;
    const viewport = viewportFor(duration);
    const image = computeSpectrogram({
      samples: sine(midiToFreq(69), duration),
      sampleRate: 44100,
      viewport,
      fftSize: 8192,
      hopSize: 1024,
    });
    expect(loudestMidi(image.levels, viewport)).toBeCloseTo(69, 0);
  });

  it('puts a lower tone further down the image than a higher one', () => {
    const duration = 1;
    const viewport = viewportFor(duration);
    const low = computeSpectrogram({
      samples: sine(midiToFreq(55), duration),
      sampleRate: 44100,
      viewport,
      fftSize: 8192,
      hopSize: 1024,
    });
    const high = computeSpectrogram({
      samples: sine(midiToFreq(76), duration),
      sampleRate: 44100,
      viewport,
      fftSize: 8192,
      hopSize: 1024,
    });
    expect(loudestMidi(low.levels, viewport)).toBeLessThan(loudestMidi(high.levels, viewport) - 10);
    expect(loudestMidi(low.levels, viewport)).toBeCloseTo(55, 0);
    expect(loudestMidi(high.levels, viewport)).toBeCloseTo(76, 0);
  });

  it('stays dark for silence', () => {
    const viewport = viewportFor(0.5);
    const image = computeSpectrogram({
      samples: new Float32Array(22050),
      sampleRate: 44100,
      viewport,
    });
    const sum = image.levels.reduce((total, value) => total + value, 0);
    expect(sum).toBe(0);
  });
});
