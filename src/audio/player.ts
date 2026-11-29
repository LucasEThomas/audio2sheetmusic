/**
 * Plays a decoded AudioBuffer. The context stays suspended until `play`,
 * which is called from a click so autoplay policy is satisfied.
 */
export class AudioPlayer {
  readonly context: AudioContext;
  private buffer: AudioBuffer | null = null;
  private source: AudioBufferSourceNode | null = null;
  private readonly gain: GainNode;
  private startedAt = 0;
  private offset = 0;
  private playing = false;
  onEnded: (() => void) | null = null;

  constructor() {
    const Ctor = window.AudioContext;
    this.context = new Ctor();
    this.gain = this.context.createGain();
    this.gain.connect(this.context.destination);
  }

  get duration(): number {
    return this.buffer?.duration ?? 0;
  }

  get isPlaying(): boolean {
    return this.playing;
  }

  get currentTime(): number {
    if (!this.buffer) return 0;
    if (!this.playing) return clamp(this.offset, 0, this.buffer.duration);
    const elapsed = this.context.currentTime - this.startedAt;
    return clamp(this.offset + elapsed, 0, this.buffer.duration);
  }

  load(buffer: AudioBuffer): void {
    this.stopSource();
    this.playing = false;
    this.buffer = buffer;
    this.offset = 0;
  }

  async play(): Promise<void> {
    if (!this.buffer) return;
    if (this.context.state !== 'running') await this.context.resume();
    if (this.playing) return;
    if (this.offset >= this.buffer.duration - 0.02) this.offset = 0;
    this.startSource();
  }

  pause(): void {
    if (!this.playing || !this.buffer) return;
    this.offset = this.currentTime;
    this.stopSource();
    this.playing = false;
  }

  async toggle(): Promise<void> {
    if (this.playing) this.pause();
    else await this.play();
  }

  seek(time: number): void {
    if (!this.buffer) return;
    const next = clamp(time, 0, this.buffer.duration);
    const wasPlaying = this.playing;
    this.stopSource();
    this.playing = false;
    this.offset = next;
    if (wasPlaying && next < this.buffer.duration - 0.02) this.startSource();
  }

  private startSource(): void {
    if (!this.buffer) return;
    const source = this.context.createBufferSource();
    source.buffer = this.buffer;
    source.connect(this.gain);
    source.onended = () => {
      if (this.source !== source) return;
      this.source = null;
      this.playing = false;
      this.offset = this.buffer?.duration ?? 0;
      this.onEnded?.();
    };
    source.start(0, this.offset);
    this.startedAt = this.context.currentTime;
    this.source = source;
    this.playing = true;
  }

  private stopSource(): void {
    const source = this.source;
    if (!source) return;
    this.source = null;
    source.onended = null;
    try {
      source.stop();
    } catch {
      /* Already stopped. */
    }
    source.disconnect();
  }
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}
