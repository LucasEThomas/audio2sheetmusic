import { fft } from './fft';
import { midiToFreq, type TimePitchViewport } from './scale';

export interface SpectrogramJob {
  samples: Float32Array;
  sampleRate: number;
  viewport: TimePitchViewport;
  fftSize?: number;
  hopSize?: number;
}

export interface SpectrogramLevels {
  /** Row-major loudness, 0 (silence) to 255 (peak). y = 0 is the highest pitch. */
  levels: Uint8Array;
  width: number;
  height: number;
}

const DEFAULT_FFT = 8192;
/** Decibels below the peak that map to black. A tighter window keeps bow noise from flooding the picture. */
const DB_RANGE = 50;
/** Darkens mid levels so partials stay brighter than the noise between them. */
const GAMMA = 1.55;

/**
 * Offline STFT of a whole buffer, resampled onto the viewport's pixels.
 * Each pixel keeps the peak magnitude of the FFT bins that fall in its
 * time and pitch cell, so partials stay visible when several columns share a frame.
 */
export function computeSpectrogram(job: SpectrogramJob, onProgress?: (fraction: number) => void): SpectrogramLevels {
  const { samples, sampleRate, viewport } = job;
  const width = Math.max(1, Math.floor(viewport.width));
  const height = Math.max(1, Math.floor(viewport.height));
  const levels = new Uint8Array(width * height);
  if (samples.length === 0 || sampleRate <= 0) return { levels, width, height };

  const fftSize = job.fftSize ?? DEFAULT_FFT;
  const hopSize = job.hopSize ?? 512;
  if ((fftSize & (fftSize - 1)) !== 0) throw new Error('fftSize must be a power of two');

  let peakSample = 0;
  for (let i = 0; i < samples.length; i++) peakSample = Math.max(peakSample, Math.abs(samples[i]));
  if (peakSample < 1e-8) return { levels, width, height };

  const frameCount = samples.length <= fftSize ? 1 : 1 + Math.floor((samples.length - fftSize) / hopSize);
  const duration = samples.length / sampleRate;
  const { window, sum } = hann(fftSize);
  const binLo = new Int32Array(height);
  const binHi = new Int32Array(height);
  const nyquist = fftSize / 2 - 1;
  let lowestBin = nyquist;
  let highestBin = 1;
  for (let y = 0; y < height; y++) {
    const midiTop = viewport.maxMidi - (y / height) * (viewport.maxMidi - viewport.minMidi);
    const midiBottom = viewport.maxMidi - ((y + 1) / height) * (viewport.maxMidi - viewport.minMidi);
    const freqLow = midiToFreq(Math.min(midiTop, midiBottom));
    const freqHigh = midiToFreq(Math.max(midiTop, midiBottom));
    let lo = Math.floor((freqLow * fftSize) / sampleRate);
    let hi = Math.ceil((freqHigh * fftSize) / sampleRate);
    lo = Math.max(1, Math.min(nyquist, lo));
    hi = Math.max(lo, Math.min(nyquist, hi));
    binLo[y] = lo;
    binHi[y] = hi;
    lowestBin = Math.min(lowestBin, lo);
    highestBin = Math.max(highestBin, hi);
  }

  const columns = new Map<number, number[]>();
  const timeSpan = viewport.timeEnd - viewport.timeStart;
  for (let x = 0; x < width; x++) {
    const time = viewport.timeStart + ((x + 0.5) / width) * timeSpan;
    const centerSample = (time / duration) * samples.length;
    let frame = Math.round((centerSample - fftSize / 2) / hopSize);
    if (frame < 0) frame = 0;
    if (frame >= frameCount) frame = frameCount - 1;
    const list = columns.get(frame);
    if (list) list.push(x);
    else columns.set(frame, [x]);
  }

  const re = new Float32Array(fftSize);
  const im = new Float32Array(fftSize);
  const magnitudes = new Float32Array(highestBin + 1);
  const peaks = new Float32Array(width * height);
  const frames = [...columns.keys()];
  let done = 0;

  for (const frame of frames) {
    re.fill(0);
    im.fill(0);
    const offset = frame * hopSize;
    for (let i = 0; i < fftSize; i++) {
      const sampleIndex = offset + i;
      re[i] = sampleIndex < samples.length ? samples[sampleIndex] * window[i] : 0;
    }
    fft(re, im);
    for (let bin = lowestBin; bin <= highestBin; bin++) {
      magnitudes[bin] = (2 * Math.hypot(re[bin], im[bin])) / sum;
    }
    const xs = columns.get(frame);
    if (xs) {
      for (const x of xs) {
        for (let y = 0; y < height; y++) {
          let mag = 0;
          for (let bin = binLo[y]; bin <= binHi[y]; bin++) {
            if (magnitudes[bin] > mag) mag = magnitudes[bin];
          }
          const index = y * width + x;
          if (mag > peaks[index]) peaks[index] = mag;
        }
      }
    }
    done += 1;
    if (onProgress && (done === frames.length || done % 20 === 0)) onProgress(done / frames.length);
  }

  let peak = 1e-12;
  for (let i = 0; i < peaks.length; i++) if (peaks[i] > peak) peak = peaks[i];
  const floor = peak * 10 ** (-DB_RANGE / 20);
  for (let i = 0; i < peaks.length; i++) {
    const mag = peaks[i] < floor ? floor : peaks[i];
    const db = 20 * Math.log10(mag / peak);
    const norm = Math.min(1, Math.max(0, (db + DB_RANGE) / DB_RANGE));
    levels[i] = Math.round(255 * norm ** GAMMA);
  }
  return { levels, width, height };
}

function hann(n: number): { window: Float32Array; sum: number } {
  const window = new Float32Array(n);
  let sum = 0;
  for (let i = 0; i < n; i++) {
    const value = 0.5 * (1 - Math.cos((2 * Math.PI * i) / n));
    window[i] = value;
    sum += value;
  }
  return { window, sum: Math.max(sum, 1e-9) };
}
