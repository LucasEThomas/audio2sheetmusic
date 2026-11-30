import type { NoteEvent } from '../notation/types';
import {
  clampSpeed,
  mixGains,
  scoreTimeAfter,
  soundingFrequency,
  wallDelayFor,
  type ListenMode,
} from './clock';
import { encodeWav } from './wav';

/**
 * Plays the decoded recording through an audio element so `preservesPitch`
 * can slow it down without dropping the pitch. Synthesized notes are
 * oscillators in the same clock: their frequencies stay at the written pitch
 * and their start times follow the recording.
 */
export class AudioPlayer {
  readonly context: AudioContext;
  private readonly media: HTMLAudioElement;
  private readonly noteGain: GainNode;
  private buffer: AudioBuffer | null = null;
  private objectUrl: string | null = null;
  private playing = false;
  private speed = 1;
  private mode: ListenMode = 'both';
  private balance = 0.5;
  private notes: NoteEvent[] = [];
  private readonly oscillators = new Set<OscillatorNode>();
  private readonly started = new Set<string>();
  private timer = 0;
  onEnded: (() => void) | null = null;

  constructor() {
    const Ctor = window.AudioContext;
    this.context = new Ctor();
    this.noteGain = this.context.createGain();
    this.noteGain.connect(this.context.destination);
    this.media = new Audio();
    this.media.preservesPitch = true;
    this.media.preload = 'auto';
    this.applyMix();
    this.media.addEventListener('ended', () => {
      if (!this.playing) return;
      this.playing = false;
      this.stopNotes();
      this.onEnded?.();
    });
  }

  get duration(): number {
    return this.buffer?.duration ?? 0;
  }

  get isPlaying(): boolean {
    return this.playing;
  }

  get playbackRate(): number {
    return this.speed;
  }

  /** Position in the recording, independent of playback speed. */
  get currentTime(): number {
    if (!this.buffer) return 0;
    const time = this.media.currentTime;
    if (!Number.isFinite(time)) return 0;
    return clamp(time, 0, this.buffer.duration);
  }

  load(buffer: AudioBuffer): void {
    this.pause();
    this.buffer = buffer;
    if (this.objectUrl) URL.revokeObjectURL(this.objectUrl);
    this.objectUrl = URL.createObjectURL(encodeWav(buffer));
    this.media.src = this.objectUrl;
    this.applySpeed();
  }

  setSpeed(speed: number): void {
    const time = this.currentTime;
    this.speed = clampSpeed(speed);
    this.applySpeed();
    if (this.playing) this.restartNotes(time);
  }

  setListen(mode: ListenMode, balance: number): void {
    this.mode = mode;
    this.balance = balance;
    this.applyMix();
  }

  setNotes(notes: NoteEvent[]): void {
    this.notes = notes;
    if (this.playing) this.restartNotes(this.currentTime);
  }

  async play(): Promise<void> {
    if (!this.buffer) return;
    if (this.context.state !== 'running') await this.context.resume();
    if (this.playing) return;
    if (this.currentTime >= this.buffer.duration - 0.02) this.media.currentTime = 0;
    await this.media.play();
    this.playing = true;
    this.restartNotes(this.currentTime);
  }

  pause(): void {
    this.media.pause();
    this.playing = false;
    this.stopNotes();
  }

  async toggle(): Promise<void> {
    if (this.playing) this.pause();
    else await this.play();
  }

  seek(time: number): void {
    if (!this.buffer) return;
    const next = clamp(time, 0, this.buffer.duration);
    try {
      this.media.currentTime = next;
    } catch {
      /* The element may not have metadata yet. The next play starts at 0. */
    }
    if (this.playing) this.restartNotes(next);
  }

  private applySpeed(): void {
    this.media.playbackRate = this.speed;
    this.media.preservesPitch = true;
  }

  private applyMix(): void {
    const gains = mixGains(this.mode, this.balance);
    this.media.volume = gains.audio;
    this.noteGain.gain.value = gains.notes;
  }

  private restartNotes(scoreNow: number): void {
    this.stopNotes();
    this.pumpFrom(scoreNow);
  }

  private pumpFrom(scoreNow: number): void {
    window.clearTimeout(this.timer);
    if (!this.playing) return;
    const horizon = scoreTimeAfter(scoreNow, 0.09, this.speed);
    for (const note of this.notes) {
      if (this.started.has(note.id)) continue;
      if (note.start + note.duration <= scoreNow + 0.004) {
        this.started.add(note.id);
        continue;
      }
      if (note.start > horizon) continue;
      this.trigger(note, scoreNow);
      this.started.add(note.id);
    }
    this.timer = window.setTimeout(() => {
      if (this.playing) this.pumpFrom(this.currentTime);
    }, 30);
  }

  private trigger(note: NoteEvent, scoreNow: number): void {
    const delay = Math.max(0, wallDelayFor(note.start, scoreNow, this.speed));
    const when = this.context.currentTime + delay;
    const duration = Math.max(0.02, note.duration / this.speed);
    for (const midi of note.pitches) {
      const osc = this.context.createOscillator();
      const gain = this.context.createGain();
      const filter = this.context.createBiquadFilter();
      const frequency = soundingFrequency(midi, this.speed);
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(frequency, when);
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(Math.min(2800, frequency * 4), when);
      const peak = 0.14 * (note.velocity ?? note.confidence ?? 0.8);
      const attack = Math.min(0.02, duration * 0.25);
      gain.gain.setValueAtTime(0.0001, when);
      gain.gain.exponentialRampToValueAtTime(Math.max(0.02, peak), when + attack);
      gain.gain.exponentialRampToValueAtTime(0.0001, when + duration);
      osc.connect(filter);
      filter.connect(gain);
      gain.connect(this.noteGain);
      osc.start(when);
      osc.stop(when + duration + 0.03);
      this.oscillators.add(osc);
      osc.onended = () => {
        this.oscillators.delete(osc);
      };
    }
  }

  private stopNotes(): void {
    window.clearTimeout(this.timer);
    this.timer = 0;
    this.started.clear();
    for (const osc of this.oscillators) {
      osc.onended = null;
      try {
        osc.stop();
      } catch {
        /* Already stopped. */
      }
      osc.disconnect();
    }
    this.oscillators.clear();
  }
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}
