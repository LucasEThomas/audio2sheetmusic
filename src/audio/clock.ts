/** Playback speed and mix. Speed stretches time. It does not change pitch. */

export const SPEED_MIN = 0.25;
export const SPEED_MAX = 1.5;
export const SPEED_PRESETS = [0.5, 0.75] as const;

export type ListenMode = 'audio' | 'notes' | 'both';

export function clampSpeed(speed: number): number {
  if (!Number.isFinite(speed)) return 1;
  return Math.min(SPEED_MAX, Math.max(SPEED_MIN, speed));
}

/** Position in the recording after `wallSeconds` of playback. */
export function scoreTimeAfter(offset: number, wallSeconds: number, speed: number): number {
  return offset + Math.max(0, wallSeconds) * clampSpeed(speed);
}

/** Wall-clock delay until a note at `noteStart` should sound. */
export function wallDelayFor(noteStart: number, scoreNow: number, speed: number): number {
  return (noteStart - scoreNow) / clampSpeed(speed);
}

/**
 * Audio and note levels. `balance` is 0 for the recording and 1 for the notes.
 * Both uses an equal-power crossfade so the middle is not quiet.
 */
export function mixGains(mode: ListenMode, balance: number): { audio: number; notes: number } {
  if (mode === 'audio') return { audio: 1, notes: 0 };
  if (mode === 'notes') return { audio: 0, notes: 1 };
  const mix = Math.min(1, Math.max(0, Number.isFinite(balance) ? balance : 0.5));
  const angle = mix * (Math.PI / 2);
  return { audio: Math.cos(angle), notes: Math.sin(angle) };
}

/**
 * Frequency of a written pitch. `speed` is accepted so callers cannot
 * accidentally scale the pitch by the playback rate: the value does not use it.
 */
export function soundingFrequency(midi: number, speed: number): number {
  clampSpeed(speed);
  return 440 * 2 ** ((midi - 69) / 12);
}
