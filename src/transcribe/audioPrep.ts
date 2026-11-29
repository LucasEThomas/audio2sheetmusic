import { MODEL_SAMPLE_RATE } from './constants';

/** Peak-normalize so a quiet take and a hot take hit the model at a similar level. */
export function normalizePeak(samples: Float32Array, target = 0.95): Float32Array {
  let peak = 0;
  for (let i = 0; i < samples.length; i++) peak = Math.max(peak, Math.abs(samples[i]));
  if (peak < 1e-5 || Math.abs(peak - target) < 0.02) return samples;
  const gain = target / peak;
  const out = new Float32Array(samples.length);
  for (let i = 0; i < samples.length; i++) out[i] = samples[i] * gain;
  return out;
}

/** Linear resampler used when the browser cannot render an offline audio graph. */
export function resampleLinear(input: Float32Array, fromRate: number, toRate: number): Float32Array {
  if (input.length === 0 || fromRate === toRate) return input;
  const outLength = Math.max(1, Math.round((input.length * toRate) / fromRate));
  const out = new Float32Array(outLength);
  const scale = fromRate / toRate;
  const last = input.length - 1;
  for (let i = 0; i < outLength; i++) {
    const pos = i * scale;
    const i0 = Math.min(last, Math.floor(pos));
    const i1 = Math.min(last, i0 + 1);
    const frac = pos - i0;
    out[i] = input[i0] * (1 - frac) + input[i1] * frac;
  }
  return out;
}

async function resampleOffline(samples: Float32Array, fromRate: number, toRate: number): Promise<Float32Array> {
  const length = Math.max(1, Math.round((samples.length * toRate) / fromRate));
  const offline = new OfflineAudioContext(1, length, toRate);
  const buffer = offline.createBuffer(1, samples.length, fromRate);
  buffer.copyToChannel(new Float32Array(samples), 0);
  const source = offline.createBufferSource();
  source.buffer = buffer;
  source.connect(offline.destination);
  source.start();
  const rendered = await offline.startRendering();
  return new Float32Array(rendered.getChannelData(0));
}

/**
 * The model hears 22050 Hz audio. The browser's offline context does the
 * lowpass; linear interpolation is only the fallback.
 */
export async function resampleToModelRate(samples: Float32Array, fromRate: number): Promise<Float32Array> {
  if (samples.length === 0 || fromRate === MODEL_SAMPLE_RATE) return samples;
  const duration = samples.length / fromRate;
  // OfflineAudioContext renders the whole buffer before it resolves. On a
  // multi-minute file that stalls the page, so long takes use a direct
  // downsample instead. A 9 second clip still goes through the audio context.
  if (duration > 20) return downsample(samples, fromRate, MODEL_SAMPLE_RATE);
  if (typeof OfflineAudioContext !== 'undefined') {
    try {
      return await resampleOffline(samples, fromRate, MODEL_SAMPLE_RATE);
    } catch {
      return resampleLinear(samples, fromRate, MODEL_SAMPLE_RATE);
    }
  }
  return resampleLinear(samples, fromRate, MODEL_SAMPLE_RATE);
}

function downsample(input: Float32Array, fromRate: number, toRate: number): Float32Array {
  if (fromRate === toRate * 2) {
    const out = new Float32Array(Math.floor(input.length / 2));
    for (let i = 0, j = 0; j < out.length; i += 2, j++) out[j] = (input[i] + (input[i + 1] ?? 0)) * 0.5;
    return out;
  }
  return resampleLinear(input, fromRate, toRate);
}
