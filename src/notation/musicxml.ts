import { KEY_FIFTHS, midiToSpelled } from './pitch';
import { QUANTA_PER_QUARTER, buildVoices, isTupletValue, type MeasureSlot } from './quantize';
import type { Score } from './types';

const NOTE_TYPE: Record<number, { type: string; dots: number }> = {
  192: { type: 'whole', dots: 0 },
  144: { type: 'half', dots: 1 },
  96: { type: 'half', dots: 0 },
  72: { type: 'quarter', dots: 1 },
  48: { type: 'quarter', dots: 0 },
  36: { type: 'eighth', dots: 1 },
  32: { type: 'quarter', dots: 0 },
  24: { type: 'eighth', dots: 0 },
  18: { type: '16th', dots: 1 },
  16: { type: 'eighth', dots: 0 },
  12: { type: '16th', dots: 0 },
  9: { type: '32nd', dots: 1 },
  8: { type: '16th', dots: 0 },
  6: { type: '32nd', dots: 0 },
  4: { type: '32nd', dots: 0 },
  3: { type: '64th', dots: 0 },
};

/** MusicXML 3.1 for the same voices the staff draws. */
export function scoreToMusicXml(score: Score, title = 'Transcription'): string {
  const measures = buildVoices(score);
  const fifths = KEY_FIFTHS[score.keySignature] ?? 0;
  const body = measures
    .map((voices, index) => measureXml(voices, index === 0 ? undefined : measures[index - 1], index, score, fifths))
    .join('');
  return `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="3.1">
  <work><work-title>${escapeXml(title)}</work-title></work>
  <identification>
    <encoding>
      <software>audio2sheetmusic</software>
      <supports element="print" type="yes" value="yes"/>
    </encoding>
  </identification>
  <part-list>
    <score-part id="P1"><part-name>Violin</part-name></score-part>
  </part-list>
  <part id="P1">
    ${body}
  </part>
</score-partwise>
`;
}

function measureXml(
  voices: MeasureSlot[][],
  previous: MeasureSlot[][] | undefined,
  index: number,
  score: Score,
  fifths: number,
): string {
  const attributes =
    index === 0
      ? `<attributes>
        <divisions>${QUANTA_PER_QUARTER}</divisions>
        <key><fifths>${fifths}</fifths></key>
        <time><beats>${score.timeSignature.beats}</beats><beat-type>${score.timeSignature.beatValue}</beat-type></time>
        <clef><sign>G</sign><line>2</line></clef>
      </attributes>
      <direction placement="above">
        <direction-type><metronome><beat-unit>quarter</beat-unit><per-minute>${Math.round(score.bpm)}</per-minute></metronome></direction-type>
        <sound tempo="${Math.round(score.bpm)}"/>
      </direction>`
      : '';
  const chunks = voices.map((slots, voiceIndex) =>
    voiceXml(slots, previous?.[voiceIndex], voiceIndex + 1, score.keySignature),
  );
  const barLength = voices[0].reduce((sum, slot) => sum + slot.units, 0);
  const rewind = voices.length > 1 ? `<backup><duration>${barLength}</duration></backup>` : '';
  return `<measure number="${index + 1}">
      ${attributes}
      ${chunks[0] ?? ''}
      ${rewind}
      ${chunks.slice(1).join('')}
    </measure>`;
}

function voiceXml(slots: MeasureSlot[], previous: MeasureSlot[] | undefined, voice: number, keySignature: string): string {
  const carried = previous?.[previous.length - 1]?.tieToNext ?? false;
  return slots
    .map((slot, index) => noteXml(slot, voice, keySignature, index === 0 ? carried : slots[index - 1].tieToNext))
    .join('');
}

function noteXml(slot: MeasureSlot, voice: number, keySignature: string, tiedFromBefore: boolean): string {
  const info = NOTE_TYPE[slot.units];
  if (!info) throw new Error(`No MusicXML type for ${slot.units} quanta`);
  const duration = slot.units;
  const dots = '<dot/>'.repeat(info.dots);
  const ties = [tiedFromBefore ? 'stop' : '', slot.tieToNext ? 'start' : ''].filter(Boolean);
  const tieXml = ties.map((type) => `<tie type="${type}"/>`).join('');
  const tuplet = tupletXml(slot);
  const notationParts = [
    ...ties.map((type) => `<tied type="${type}"/>`),
    tuplet.notation,
  ].filter(Boolean);
  const notations = notationParts.length ? `<notations>${notationParts.join('')}</notations>` : '';
  if (slot.kind === 'rest') {
    return `<note><rest/><duration>${duration}</duration><voice>${voice}</voice><type>${info.type}</type>${dots}</note>`;
  }
  const stem = voice === 1 ? 'up' : 'down';
  return slot.pitches
    .map((pitch, index) => {
      const spelled = midiToSpelled(pitch, keySignature);
      const chord = index > 0 ? '<chord/>' : '';
      const alter = spelled.alter === 0 ? '' : `<alter>${spelled.alter}</alter>`;
      const time = index === 0 ? tuplet.time : '';
      const written = index === 0 ? notations : tieXml ? `<notations>${ties.map((type) => `<tied type="${type}"/>`).join('')}</notations>` : '';
      return `<note>${chord}<pitch><step>${spelled.step}</step>${alter}<octave>${spelled.octave}</octave></pitch><duration>${duration}</duration>${tieXml}<voice>${voice}</voice><type>${info.type}</type>${dots}${time}<stem>${stem}</stem>${written}</note>`;
    })
    .join('');
}

function tupletXml(slot: MeasureSlot): { time: string; notation: string } {
  const mark = slot.kind === 'note' ? slot.tuplet : undefined;
  if (!mark || !isTupletValue(slot.units)) return { time: '', notation: '' };
  const time = `<time-modification><actual-notes>${mark.actual}</actual-notes><normal-notes>${mark.normal}</normal-notes></time-modification>`;
  const notation = mark.place === 'middle' ? '' : `<tuplet type="${mark.place}" bracket="yes"/>`;
  return { time, notation };
}

function escapeXml(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}
