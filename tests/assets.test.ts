import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { localAssetUrl } from '../src/transcribe/assets';
import { normalizePeak, resampleLinear, resampleToModelRate } from '../src/transcribe/audioPrep';
import { synthesizeDoubleStop } from '../src/audio/synth';
import { fft } from '../src/spectrogram/fft';

describe('local model URLs', () => {
  it('resolves model files on the page origin for a project site and for the dev server', () => {
    const pages = localAssetUrl('./', 'https://example.github.io/audio2sheetmusic/index.html', 'models/basic-pitch/model.json');
    expect(pages).toBe('https://example.github.io/audio2sheetmusic/models/basic-pitch/model.json');
    expect(new URL(pages).origin).toBe('https://example.github.io');

    const wasm = localAssetUrl('./', 'http://127.0.0.1:4173/', 'vendor/tfjs/');
    expect(wasm).toBe('http://127.0.0.1:4173/vendor/tfjs/');
    expect(wasm.endsWith('/')).toBe(true);

    const rooted = localAssetUrl('/', 'http://localhost:5173/listen', 'models/basic-pitch/model.json');
    expect(rooted).toBe('http://localhost:5173/models/basic-pitch/model.json');
  });

  it('ships the Basic Pitch weights as relative files, not a hosted URL', () => {
    const modelPath = path.resolve('node_modules/@spotify/basic-pitch/model/model.json');
    const model = JSON.parse(readFileSync(modelPath, 'utf8')) as {
      weightsManifest: Array<{ paths: string[] }>;
    };
    const paths = model.weightsManifest.flatMap((group) => group.paths);
    expect(paths).toEqual(['group1-shard1of1.bin']);
    expect(statSync(path.resolve('node_modules/@spotify/basic-pitch/model/group1-shard1of1.bin')).size).toBeGreaterThan(100_000);
    for (const name of ['tfjs-backend-wasm.wasm', 'tfjs-backend-wasm-simd.wasm', 'tfjs-backend-wasm-threaded-simd.wasm']) {
      expect(statSync(path.resolve('node_modules/@tensorflow/tfjs-backend-wasm/dist', name)).size).toBeGreaterThan(10_000);
    }
  });

  it('does not point the app source at a third-party model host', () => {
    const banned = ['unpkg.com', 'jsdelivr.net', 'tfhub.dev', 'storage.googleapis.com'];
    const files = [...walk('src'), 'index.html'];
    const offenders: string[] = [];
    for (const file of files) {
      const text = readFileSync(file, 'utf8');
      for (const host of banned) {
        if (text.includes(host)) offenders.push(`${file} mentions ${host}`);
      }
    }
    expect(offenders).toEqual([]);
  });
});

describe('audio prepared for the model', () => {
  it('normalizes a quiet buffer and leaves silence alone', () => {
    const quiet = new Float32Array([0.2, -0.1, 0.05]);
    const peaked = normalizePeak(quiet);
    expect(Math.max(...peaked)).toBeCloseTo(0.95, 5);
    expect(quiet[0]).toBeCloseTo(0.2, 5);
    const silent = new Float32Array(8);
    expect(normalizePeak(silent)).toBe(silent);
  });

  it('resamples to 22050 Hz', async () => {
    const input = new Float32Array(100);
    input[10] = 1;
    const linear = resampleLinear(input, 44100, 22050);
    expect(linear.length).toBe(50);
    const same = await resampleToModelRate(input, 22050);
    expect(same).toBe(input);
    const down = await resampleToModelRate(input, 44100);
    expect(down.length).toBe(50);
  });

  it('synthesizes a double-stop with energy at A4 and E5', () => {
    const { samples, sampleRate } = synthesizeDoubleStop();
    expect(samples.length).toBeGreaterThan(sampleRate);
    const size = 8192;
    const start = Math.floor(sampleRate * 0.7);
    const re = new Float32Array(size);
    const im = new Float32Array(size);
    for (let i = 0; i < size; i++) re[i] = samples[start + i] ?? 0;
    fft(re, im);
    const magnitude = (bin: number) => Math.hypot(re[bin] ?? 0, im[bin] ?? 0);
    const near = (freq: number) => {
      const center = Math.round((freq * size) / sampleRate);
      let best = 0;
      for (let bin = center - 2; bin <= center + 2; bin++) best = Math.max(best, magnitude(bin));
      return best;
    };
    const quiet = magnitude(Math.round((1000 * size) / sampleRate));
    expect(near(440)).toBeGreaterThan(quiet * 4);
    expect(near(659.25)).toBeGreaterThan(quiet * 4);
  });
});

function walk(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = path.join(dir, entry);
    if (statSync(full).isDirectory()) out.push(...walk(full));
    else if (/\.(ts|css|html)$/.test(entry)) out.push(full);
  }
  return out;
}
