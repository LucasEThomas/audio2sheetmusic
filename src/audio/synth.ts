export interface SynthBuffer {
  samples: Float32Array;
  sampleRate: number;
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
