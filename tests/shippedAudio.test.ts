import { readdirSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { SAMPLE_MELODY, synthesizeSampleMelody } from '../src/audio/sampleMelody';
import { unexpectedMp3s } from '../scripts/distAudio.mjs';

const SKIP = new Set(['node_modules', 'dist', 'local-samples', '.git']);

describe('published audio', () => {
  it('keeps recordings out of the tree the site is built from', () => {
    expect(findAudio(process.cwd())).toEqual([]);
  });

  it('rejects an unlisted mp3 and allows a generated sample on the list', () => {
    expect(unexpectedMp3s(['short_fiddle_part.mp3', 'models/basic-pitch/model.json'])).toEqual([
      'short_fiddle_part.mp3',
    ]);
    expect(unexpectedMp3s(['samples/generated-melody.mp3'], new Set(['samples/generated-melody.mp3']))).toEqual(
      [],
    );
    expect(unexpectedMp3s([])).toEqual([]);
  });

  it('synthesizes a short melody that includes a double-stop', () => {
    const doubles = SAMPLE_MELODY.filter((note, index) =>
      SAMPLE_MELODY.some(
        (other, otherIndex) =>
          otherIndex !== index && other.midi !== note.midi && Math.abs(other.start - note.start) < 0.02,
      ),
    );
    expect(doubles.length).toBeGreaterThanOrEqual(4);
    const tone = synthesizeSampleMelody();
    expect(tone.sampleRate).toBe(44100);
    expect(tone.samples.length).toBeGreaterThan(tone.sampleRate * 2);
  });
});

function findAudio(dir: string): string[] {
  const found: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (SKIP.has(entry.name)) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) found.push(...findAudio(full));
    else if (entry.isFile() && /\.(mp3|wav|flac|m4a|ogg)$/i.test(entry.name)) {
      found.push(path.relative(process.cwd(), full));
    }
  }
  return found;
}
