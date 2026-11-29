import { mixToMono } from '../audio/buffer';
import { synthesizeBowed } from '../audio/synth';
import { buildVoices } from '../notation/quantize';
import { cleanupNotes, DEFAULT_CLEANUP } from '../transcribe/cleanup';
import { createTranscriber } from '../transcribe/client';
import { DEFAULT_DECODE } from '../transcribe/constants';
import { modelOutputToNotes } from '../transcribe/decode';
import { estimateBpm, prepareForStaff } from '../transcribe/score';
import type { NoteEvent } from '../notation/types';
import { DOUBLE_STOP_CLIP, DRONE_CLIP, MELODY_CLIP, toReference } from './clips';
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
}

const TOLERANCES = [0.1, 0.2];

/**
 * Transcribe the fiddle sample and the synthesized clips with the same
 * defaults as the page, then score onset and pitch. Runs only from `?eval=1`.
 */
export async function runEvaluation(onStatus?: (message: string) => void): Promise<EvalReport> {
  const transcriber = createTranscriber();
  const report: EvalReport = { onsetTolerancesSec: TOLERANCES, clips: [] };
  try {
    onStatus?.('Loading the fiddle sample…');
    const response = await fetch(`${import.meta.env.BASE_URL}short_fiddle_part.mp3`);
    if (!response.ok) throw new Error(`Sample request failed (HTTP ${response.status}).`);
    const encoded = await response.arrayBuffer();
    const context = new AudioContext();
    const decoded = await context.decodeAudioData(encoded.slice(0));
    report.clips.push(
      await scoreClip('fiddle', mixToMono(decoded), decoded.sampleRate, FIDDLE_REFERENCE, transcriber, onStatus),
    );
    await context.close();

    const synthesized: Array<{ name: string; notes: typeof MELODY_CLIP }> = [
      { name: 'melody', notes: MELODY_CLIP },
      { name: 'melody-over-drone', notes: DRONE_CLIP },
      { name: 'double-stops', notes: DOUBLE_STOP_CLIP },
    ];
    for (const clip of synthesized) {
      const tone = synthesizeBowed(clip.notes);
      report.clips.push(
        await scoreClip(clip.name, tone.samples, tone.sampleRate, toReference(clip.notes), transcriber, onStatus),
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
): Promise<ClipReport> {
  onStatus?.(`Transcribing ${name}…`);
  const output = await transcriber.transcribe(samples, sampleRate, (progress) => {
    const percent = Math.round(progress.fraction * 100);
    if (progress.stage === 'model') onStatus?.(`Loading the transcription model… ${percent}%`);
    else if (progress.stage === 'infer') onStatus?.(`Transcribing ${name}… ${percent}%`);
  });
  const notes = cleanupNotes(modelOutputToNotes(output, DEFAULT_DECODE), DEFAULT_CLEANUP);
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
