/** A note reduced to what the scorer compares: MIDI pitch and onset time. */
export interface NotePoint {
  pitch: number;
  start: number;
  duration: number;
  confidence?: number;
}

export interface ScoreResult {
  onsetToleranceSec: number;
  precision: number;
  recall: number;
  f1: number;
  matches: number;
  referenceCount: number;
  hypothesisCount: number;
}

/**
 * Onset-and-pitch precision and recall.
 * A hypothesis matches a reference note when the MIDI pitch is the same and
 * the onsets differ by at most `onsetToleranceSec`. Each note is used once.
 * Pairs are taken closest-onset first.
 */
export function scoreTranscription(
  reference: readonly NotePoint[],
  hypothesis: readonly NotePoint[],
  onsetToleranceSec: number,
): ScoreResult {
  const pairs: Array<{ referenceIndex: number; hypothesisIndex: number; distance: number }> = [];
  for (let referenceIndex = 0; referenceIndex < reference.length; referenceIndex++) {
    const expected = reference[referenceIndex];
    if (!expected) continue;
    for (let hypothesisIndex = 0; hypothesisIndex < hypothesis.length; hypothesisIndex++) {
      const actual = hypothesis[hypothesisIndex];
      if (!actual || actual.pitch !== expected.pitch) continue;
      const distance = Math.abs(actual.start - expected.start);
      if (distance <= onsetToleranceSec) pairs.push({ referenceIndex, hypothesisIndex, distance });
    }
  }
  pairs.sort((a, b) => a.distance - b.distance || a.referenceIndex - b.referenceIndex);
  const usedReference = new Set<number>();
  const usedHypothesis = new Set<number>();
  let matches = 0;
  for (const pair of pairs) {
    if (usedReference.has(pair.referenceIndex) || usedHypothesis.has(pair.hypothesisIndex)) continue;
    usedReference.add(pair.referenceIndex);
    usedHypothesis.add(pair.hypothesisIndex);
    matches += 1;
  }
  const precision = hypothesis.length === 0 ? (reference.length === 0 ? 1 : 0) : matches / hypothesis.length;
  const recall = reference.length === 0 ? 1 : matches / reference.length;
  const f1 = precision + recall === 0 ? 0 : (2 * precision * recall) / (precision + recall);
  return {
    onsetToleranceSec,
    precision,
    recall,
    f1,
    matches,
    referenceCount: reference.length,
    hypothesisCount: hypothesis.length,
  };
}
