export interface SynthBuffer {
  samples: Float32Array;
  sampleRate: number;
}

export interface BowedNote {
  midi: number;
  start: number;
  duration: number;
  /** Relative amplitude. Defaults to 0.9. */
  gain?: number;
  /**
   * Seconds to reach full amplitude. Defaults to 0.045, which the existing
   * evaluation clips rely on. Shorter notes can pass a smaller attack.
   */
  attack?: number;
}

/**
 * A bowed-string tone: a rolled-off sawtooth (harmonics falling faster than 1/k)
 * plus a short burst of bow noise. Simultaneous notes are mixed, so a
 * double-stop is two fundamentals rather than a stack of pure sines.
 */
export function synthesizeBowed(events: readonly BowedNote[], sampleRate = 22050): SynthBuffer {
  const end = events.reduce((latest, event) => Math.max(latest, event.start + event.duration), 0) + 0.12;
  const length = Math.max(1, Math.floor(sampleRate * end));
  const samples = new Float32Array(length);
  const harmonics = 16;
  for (const event of events) {
    const freq = 440 * 2 ** ((event.midi - 69) / 12);
    const gain = event.gain ?? 0.9;
    const startIndex = Math.max(0, Math.floor(event.start * sampleRate));
    const stopIndex = Math.min(length, Math.floor((event.start + event.duration) * sampleRate));
    let phase = 0;
    for (let index = startIndex; index < stopIndex; index++) {
      const time = (index - startIndex) / sampleRate;
      const attack = Math.min(1, time / (event.attack ?? 0.045));
      const release = Math.min(1, Math.max(0, (event.duration - time) / 0.07));
      const vibrato = 1 + 0.0035 * Math.sin(2 * Math.PI * 5.2 * time);
      phase += (2 * Math.PI * freq * vibrato) / sampleRate;
      let sample = 0;
      for (let harmonic = 1; harmonic <= harmonics; harmonic++) {
        const sign = harmonic % 2 === 0 ? -1 : 1;
        const amplitude = harmonic === 1 ? 1 : sign / harmonic;
        sample += amplitude * Math.sin(phase * harmonic);
      }
      const noise = (hashUnit(index + event.midi * 17) - 0.5) * 0.04 * Math.exp(-time * 8);
      const bow = 1 + 0.03 * Math.sin(2 * Math.PI * 6.5 * time);
      samples[index] += (sample * 0.22 + noise) * attack * release * bow * gain;
    }
  }
  let peak = 0;
  for (const sample of samples) peak = Math.max(peak, Math.abs(sample));
  if (peak > 0) {
    const scale = 0.82 / peak;
    for (let index = 0; index < samples.length; index++) samples[index] *= scale;
  }
  return { samples, sampleRate };
}

function hashUnit(value: number): number {
  const hashed = Math.sin(value * 127.1) * 43758.5453;
  return hashed - Math.floor(hashed);
}

/**
 * A4 and E5 together, with a few harmonics and a slow vibrato, so a polyphonic
 * transcriber has a double-stop to find. This is generated in the page; it is
 * not a recording.
 */
export function synthesizeDoubleStop(sampleRate = 44100): SynthBuffer {
  const duration = 2.4;
  const length = Math.floor(sampleRate * duration);
  const samples = new Float32Array(length);
  const fundamentals = [440, 659.255];
  const series = [1, 0.55, 0.32, 0.18, 0.1, 0.06];
  for (let i = 0; i < length; i++) {
    const time = i / sampleRate;
    const attack = Math.min(1, time / 0.06);
    const release = Math.min(1, Math.max(0, (duration - time) / 0.12));
    let sample = 0;
    for (const freq of fundamentals) {
      const vibrato = freq * (1 + 0.0035 * Math.sin(2 * Math.PI * 5.1 * time));
      for (let harmonic = 0; harmonic < series.length; harmonic++) {
        sample += series[harmonic] * Math.sin(2 * Math.PI * vibrato * (harmonic + 1) * time);
      }
    }
    samples[i] = sample * attack * release * 0.08;
  }
  return { samples, sampleRate };
}
