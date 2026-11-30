import { mixToMono } from '../audio/buffer';
import { synthesizeBowed } from '../audio/synth';
import { buildVoices } from '../notation/quantize';
import { cleanupNotes, DEFAULT_CLEANUP } from '../transcribe/cleanup';
import { createTranscriber } from '../transcribe/client';
import { DEFAULT_DECODE, FAST_DECODE, type DecodeOptions } from '../transcribe/constants';
import { modelOutputToNotes } from '../transcribe/decode';
import { estimateBpm, prepareForStaff } from '../transcribe/score';
import type { NoteEvent } from '../notation/types';
import { DOUBLE_STOP_CLIP, DRONE_CLIP, MELODY_CLIP, TRILL_CLIP, toReference } from './clips';
import { FIDDLE_REFERENCE } from './fiddleReference';
import { scoreTranscription, type NotePoint, type ScoreResult } from './metrics';

export interface ClipReport {
  name: string;
  voiceCount: number;
  chordCount: number;
  hypothesis: NotePoint[];
  scores: ScoreResult[];
}

export interface EvalReport {
  onsetTolerancesSec: number[];
  clips: ClipReport[];
  /** Clip names left out because their local audio file was not available. */
  skipped: string[];
}

const TOLERANCES = [0.1, 0.2];

/**
 * Transcribe the synthesized clips, and the private fiddle clip when the
 * eval harness has injected it, with the same defaults as the page. Then
 * score onset and pitch. Runs only from `?eval=1`.
 *
 * The harness reads `local-samples/short_fiddle_part.mp3` and, when the file
 * exists, sets `globalThis.__localFiddleMp3` to its base64 contents before
 * the page loads. A missing file leaves that value empty and this clip is
 * skipped. The recording is never fetched from the site.
 */
export async function runEvaluation(onStatus?: (message: string) => void): Promise<EvalReport> {
  const transcriber = createTranscriber();
  const report: EvalReport = { onsetTolerancesSec: TOLERANCES, clips: [], skipped: [] };
  try {
    const fiddle = injectedFiddleBytes();
    if (!fiddle) {
      report.skipped.push('fiddle');
      onStatus?.('Skipping the fiddle clip. local-samples/short_fiddle_part.mp3 is not available.');
    } else {
      onStatus?.('Decoding the local fiddle clip…');
      const context = new AudioContext();
      const decoded = await context.decodeAudioData(fiddle.slice(0));
      report.clips.push(
        await scoreClip('fiddle', mixToMono(decoded), decoded.sampleRate, FIDDLE_REFERENCE, transcriber, onStatus),
      );
      await context.close();
    }

    const synthesized: Array<{ name: string; notes: typeof MELODY_CLIP; decode?: DecodeOptions }> = [
      { name: 'melody', notes: MELODY_CLIP },
      { name: 'melody-over-drone', notes: DRONE_CLIP },
      { name: 'double-stops', notes: DOUBLE_STOP_CLIP },
      { name: 'trills-default', notes: TRILL_CLIP },
      { name: 'trills-fast', notes: TRILL_CLIP, decode: FAST_DECODE },
    ];
    for (const clip of synthesized) {
      const tone = synthesizeBowed(clip.notes);
      report.clips.push(
        await scoreClip(
          clip.name,
          tone.samples,
          tone.sampleRate,
          toReference(clip.notes),
          transcriber,
          onStatus,
          clip.decode ?? DEFAULT_DECODE,
        ),
      );
    }
  } finally {
    transcriber.cancel();
  }
  return report;
}

async function scoreClip(
  name: string,
  samples: Float32Array,
  sampleRate: number,
  reference: readonly NotePoint[],
  transcriber: ReturnType<typeof createTranscriber>,
  onStatus?: (message: string) => void,
  decode: DecodeOptions = DEFAULT_DECODE,
): Promise<ClipReport> {
  onStatus?.(`Transcribing ${name}…`);
  const output = await transcriber.transcribe(samples, sampleRate, (progress) => {
    const percent = Math.round(progress.fraction * 100);
    if (progress.stage === 'model') onStatus?.(`Loading the transcription model… ${percent}%`);
    else if (progress.stage === 'infer') onStatus?.(`Transcribing ${name}… ${percent}%`);
  });
  const notes = cleanupNotes(modelOutputToNotes(output, decode), DEFAULT_CLEANUP);
  const hypothesis = toPoints(notes);
  const bpm = estimateBpm(notes);
  let voiceCount = 1;
  try {
    const measures = buildVoices({
      notes,
      bpm,
      timeSignature: { beats: 4, beatValue: 4 },
      keySignature: 'C',
    });
    if (measures.some((measure) => measure.length > 1)) voiceCount = 2;
  } catch {
    voiceCount = 1;
  }
  return {
    name,
    voiceCount,
    chordCount: prepareForStaff(notes).filter((note) => note.pitches.length > 1).length,
    hypothesis,
    scores: TOLERANCES.map((tolerance) => scoreTranscription(reference, hypothesis, tolerance)),
  };
}

function toPoints(notes: readonly NoteEvent[]): NotePoint[] {
  return notes.flatMap((note) =>
    note.pitches.map((pitch) => ({
      pitch,
      start: round(note.start),
      duration: round(note.duration),
      confidence: round(note.confidence ?? note.velocity ?? 0),
    })),
  );
}

function round(value: number): number {
  return Math.round(value * 1000) / 1000;
}

/** Base64 MP3 placed on the page by `scripts/eval.mjs` before navigation. */
function injectedFiddleBytes(): ArrayBuffer | null {
  const encoded = (globalThis as { __localFiddleMp3?: string | null }).__localFiddleMp3;
  if (!encoded) return null;
  const binary = atob(encoded);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index++) bytes[index] = binary.charCodeAt(index);
  return bytes.buffer;
}
