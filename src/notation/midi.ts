import { Midi } from '@tonejs/midi';
import { KEY_FIFTHS } from './pitch';
import type { NoteEvent, Score } from './types';

/** MIDI key-signature name used by @tonejs/midi. Minor keys use the relative major's signature. */
const MIDI_KEY: Record<string, { key: string; scale: 'major' | 'minor' }> = {
  C: { key: 'C', scale: 'major' },
  G: { key: 'G', scale: 'major' },
  D: { key: 'D', scale: 'major' },
  A: { key: 'A', scale: 'major' },
  E: { key: 'E', scale: 'major' },
  F: { key: 'F', scale: 'major' },
  Bb: { key: 'Bb', scale: 'major' },
  Eb: { key: 'Eb', scale: 'major' },
  Am: { key: 'C', scale: 'minor' },
  Em: { key: 'G', scale: 'minor' },
  Bm: { key: 'D', scale: 'minor' },
  Dm: { key: 'F', scale: 'minor' },
  Gm: { key: 'Bb', scale: 'minor' },
};

/**
 * A performance MIDI file of the edited notes, in seconds, with the tempo,
 * meter, and key chosen on the staff. This is not the quantized engraving.
 */
export function notesToMidi(notes: NoteEvent[], score: Pick<Score, 'bpm' | 'timeSignature' | 'keySignature'>, name = 'Transcription'): Uint8Array {
  const midi = new Midi();
  midi.name = name;
  midi.header.setTempo(score.bpm);
  midi.header.timeSignatures.push({
    ticks: 0,
    timeSignature: [score.timeSignature.beats, score.timeSignature.beatValue],
    measures: 0,
  });
  const key = MIDI_KEY[score.keySignature] ?? { key: 'C', scale: 'major' as const };
  midi.header.keySignatures.push({ ticks: 0, key: key.key, scale: key.scale });
  const track = midi.addTrack();
  track.name = 'Violin';
  for (const note of notes) {
    const velocity = clamp(note.velocity ?? note.confidence ?? 0.8);
    for (const pitch of note.pitches) {
      if (!Number.isInteger(pitch) || pitch < 0 || pitch > 127 || !(note.duration > 0)) continue;
      track.addNote({
        midi: pitch,
        time: Math.max(0, note.start),
        duration: note.duration,
        velocity,
      });
    }
  }
  return repairKeySignature(midi.toArray(), KEY_FIFTHS[score.keySignature] ?? 0, key.scale === 'minor' ? 1 : 0);
}

/**
 * @tonejs/midi 2.0.28 writes the key-signature byte as `index + 7` instead of
 * the signed sharp/flat count. MuseScore would read that as the wrong key.
 */
function repairKeySignature(bytes: Uint8Array, fifths: number, scale: number): Uint8Array {
  const copy = new Uint8Array(bytes);
  for (let i = 0; i < copy.length - 4; i++) {
    if (copy[i] === 0xff && copy[i + 1] === 0x59 && copy[i + 2] === 0x02) {
      copy[i + 3] = fifths & 0xff;
      copy[i + 4] = scale;
    }
  }
  return copy;
}

function clamp(value: number): number {
  if (!Number.isFinite(value)) return 0.8;
  return Math.min(1, Math.max(0, value));
}
