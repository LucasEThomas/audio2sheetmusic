import { Midi } from '@tonejs/midi';
import { describe, expect, it } from 'vitest';
import { notesToMidi } from '../src/notation/midi';
import { scoreToMusicXml } from '../src/notation/musicxml';
import type { NoteEvent, Score } from '../src/notation/types';

function note(id: string, pitches: number[], start: number, duration: number): NoteEvent {
  return { id, pitches, start, duration, velocity: 0.8 };
}

describe('MusicXML and MIDI export', () => {
  const score: Score = {
    bpm: 90,
    timeSignature: { beats: 4, beatValue: 4 },
    keySignature: 'D',
    notes: [
      note('drone', [62], 0, 6),
      note('m1', [74], 0, 1),
      note('m2', [76, 81], 1, 1),
      note('m3', [77], 2, 1),
      note('m4', [74], 3, 1),
    ],
  };

  it('writes MusicXML that matches the two voices, the key, and the ties', () => {
    const xml = scoreToMusicXml(score, 'Fiddle & drone');
    expect(xml.startsWith('<?xml version="1.0" encoding="UTF-8"?>')).toBe(true);
    expect(xml).toContain('<score-partwise version="3.1">');
    expect(xml).toContain('<fifths>2</fifths>');
    expect(xml).toContain('<beats>4</beats><beat-type>4</beat-type>');
    expect(xml).toContain('<per-minute>90</per-minute>');
    expect(xml).toContain('<sound tempo="90"/>');
    expect(xml).toContain('Fiddle &amp; drone');
    expect(xml).toContain('<voice>1</voice>');
    expect(xml).toContain('<voice>2</voice>');
    expect(xml).toContain('<backup>');
    expect(xml).toContain('<chord/>');
    expect(xml).toContain('<tie type="start"/>');
    expect(xml).toContain('<tie type="stop"/>');

    const parsed = readNotes(xml);
    const upper = parsed.filter((item) => item.voice === 1 && !item.rest).map((item) => item.pitches.join('+'));
    const lower = parsed.filter((item) => item.voice === 2 && !item.rest).map((item) => item.pitches.join('+'));
    expect(upper[0]).toBe('D5');
    expect(upper).toContain('E5+A5');
    expect(lower.every((pitch) => pitch === 'D4')).toBe(true);
    expect(lower.length).toBeGreaterThan(1);
    for (const measure of groupMeasures(xml)) {
      for (const voice of [1, 2]) {
        const total = measure.filter((item) => item.voice === voice).reduce((sum, item) => sum + item.duration, 0);
        expect(total).toBe(192);
      }
    }
  });

  it('writes MIDI with the edited times, tempo, meter, and both pitches', () => {
    const bytes = notesToMidi(score.notes, score, 'Take');
    const midi = new Midi(bytes);
    expect(midi.header.tempos[0].bpm).toBeCloseTo(90, 2);
    expect(midi.header.timeSignatures[0].timeSignature).toEqual([4, 4]);
    expect(midi.header.keySignatures[0]).toMatchObject({ key: 'D', scale: 'major' });
    const pitches = midi.tracks[0].notes.map((item) => item.midi).sort((a, b) => a - b);
    expect(pitches).toEqual([62, 74, 74, 76, 77, 81]);
    const drone = midi.tracks[0].notes.find((item) => item.midi === 62);
    expect(drone?.duration).toBeCloseTo(6, 2);
  });
});

interface ParsedNote {
  voice: number;
  rest: boolean;
  pitches: string[];
  duration: number;
}

function readNotes(xml: string): ParsedNote[] {
  const notes: ParsedNote[] = [];
  for (const block of xml.match(/<note>[\s\S]*?<\/note>/g) ?? []) {
    const voice = Number(block.match(/<voice>(\d+)<\/voice>/)?.[1] ?? 0);
    const duration = Number(block.match(/<duration>(\d+)<\/duration>/)?.[1] ?? 0);
    const rest = block.includes('<rest/>') || block.includes('<rest ');
    const previous = notes[notes.length - 1];
    if (block.includes('<chord/>') && previous) {
      previous.pitches.push(pitchOf(block));
      continue;
    }
    notes.push({ voice, rest, duration, pitches: rest ? [] : [pitchOf(block)] });
  }
  return notes;
}

function groupMeasures(xml: string): ParsedNote[][] {
  return (xml.match(/<measure number="\d+">[\s\S]*?<\/measure>/g) ?? []).map((measure) => readNotes(measure));
}

function pitchOf(block: string): string {
  const step = block.match(/<step>([A-G])<\/step>/)?.[1] ?? '?';
  const alter = Number(block.match(/<alter>(-?\d+)<\/alter>/)?.[1] ?? 0);
  const octave = block.match(/<octave>(\d+)<\/octave>/)?.[1] ?? '';
  const accidental = alter === 1 ? '#' : alter === -1 ? 'b' : '';
  return `${step}${accidental}${octave}`;
}
