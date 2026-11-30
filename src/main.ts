import { decodeAudio, looksLikeHtml, mixToMono } from './audio/buffer';
import { loadRemoteAudio, readAudioFile } from './audio/import';
import { clampSpeed, type ListenMode } from './audio/clock';
import { AudioPlayer } from './audio/player';
import { synthesizeSampleMelody } from './audio/sampleMelody';
import { synthesizeDoubleStop, type SynthBuffer } from './audio/synth';
import { formatTime } from './format';
import { scoreToMusicXml } from './notation/musicxml';
import { midiToNoteName } from './notation/pitch';
import { buildVoices } from './notation/quantize';
import { createStaff } from './notation/staff';
import type { NoteEvent, Score, TimeSignature } from './notation/types';
import { makeViewport } from './spectrogram/scale';
import { createSpectrogram, type NoteEdit, type SpectrogramNote } from './spectrogram/view';
import { renderSpectrogram } from './spectrogram/workerClient';
import type { TranscribeProgress, Transcriber } from './transcribe/client';
import { DEFAULT_DECODE, FAST_DECODE, type DecodeOptions, type ModelMatrices } from './transcribe/constants';
import {
  addNote,
  deleteNote,
  EditHistory,
  moveNote,
  nudgeNote,
  nudgeNoteLength,
  resizeNoteEnd,
  resizeNoteStart,
  sameMusic,
} from './transcribe/edit';
import { cleanupNotes, type CleanupOptions } from './transcribe/cleanup';
import { estimateBpm, estimateKey, prepareForStaff } from './transcribe/score';
import './styles.css';

const HELPER_KEY = 'audio2sheet.helper';

const KEY_LABELS: Record<string, string> = {
  C: 'C major',
  G: 'G major',
  D: 'D major',
  A: 'A major',
  E: 'E major',
  F: 'F major',
  Bb: 'B-flat major',
  Eb: 'E-flat major',
  Am: 'A minor',
  Em: 'E minor',
  Bm: 'B minor',
  Dm: 'D minor',
  Gm: 'G minor',
};

const sampleButton = mustGet<HTMLButtonElement>('sample');
const doubleStopButton = mustGet<HTMLButtonElement>('double-stop');
const recordButton = mustGet<HTMLButtonElement>('record');
const fileInput = mustGet<HTMLInputElement>('file');
const urlForm = mustGet<HTMLFormElement>('url-form');
const urlInput = mustGet<HTMLInputElement>('url');
const helperDetails = mustGet<HTMLDetailsElement>('helper-details');
const helperInput = mustGet<HTMLInputElement>('helper');
const statusEl = mustGet<HTMLParagraphElement>('status');
const progressEl = mustGet<HTMLProgressElement>('progress');
const busyEl = mustGet<HTMLDivElement>('busy');
const busyLabel = mustGet<HTMLParagraphElement>('busy-label');
const playButton = mustGet<HTMLButtonElement>('play');
const playNotesButton = mustGet<HTMLButtonElement>('play-notes');
const listenModeInput = mustGet<HTMLSelectElement>('listen-mode');
const balanceInput = mustGet<HTMLInputElement>('balance');
const balanceValue = mustGet<HTMLOutputElement>('balance-value');
const speedInput = mustGet<HTMLInputElement>('speed');
const speedValue = mustGet<HTMLOutputElement>('speed-value');
const speedHalfButton = mustGet<HTMLButtonElement>('speed-half');
const speedThreeQuarterButton = mustGet<HTMLButtonElement>('speed-three-quarter');
const presetDefaultButton = mustGet<HTMLButtonElement>('preset-default');
const presetFastButton = mustGet<HTMLButtonElement>('preset-fast');
const noteLabelsInput = mustGet<HTMLInputElement>('note-labels');
const seekInput = mustGet<HTMLInputElement>('seek');
const clock = mustGet<HTMLSpanElement>('clock');
const readout = mustGet<HTMLSpanElement>('readout');
const drop = mustGet<HTMLDivElement>('drop');
const staffRoot = mustGet<HTMLDivElement>('staff');
const specScroll = mustGet<HTMLDivElement>('spec-scroll');
const onsetInput = mustGet<HTMLInputElement>('onset');
const frameInput = mustGet<HTMLInputElement>('frame');
const minLengthInput = mustGet<HTMLInputElement>('min-length');
const onsetValue = mustGet<HTMLOutputElement>('onset-value');
const frameValue = mustGet<HTMLOutputElement>('frame-value');
const minLengthValue = mustGet<HTMLOutputElement>('min-length-value');
const bpmInput = mustGet<HTMLInputElement>('bpm');
const keySelect = mustGet<HTMLSelectElement>('key');
const meterSelect = mustGet<HTMLSelectElement>('meter');
const undoButton = mustGet<HTMLButtonElement>('undo');
const redoButton = mustGet<HTMLButtonElement>('redo');
const deleteButton = mustGet<HTMLButtonElement>('delete-note');
const applyButton = mustGet<HTMLButtonElement>('apply-settings');
const settingsNote = mustGet<HTMLParagraphElement>('settings-note');
const ghostInput = mustGet<HTMLInputElement>('ghosts');
const rangeInput = mustGet<HTMLInputElement>('range-filter');
const exportMidiButton = mustGet<HTMLButtonElement>('export-midi');
const exportXmlButton = mustGet<HTMLButtonElement>('export-xml');

const player = new AudioPlayer();
const staff = createStaff(staffRoot);
const spectrogram = createSpectrogram({
  axis: mustGet('pitch-axis'),
  scroll: specScroll,
  stage: mustGet('spec-stage'),
  canvases: mustGet('canvases'),
  bitmap: mustGet('bitmap'),
  overlay: mustGet('overlay'),
  ruler: mustGet('ruler'),
});

interface Engine {
  transcriber: Transcriber;
  decodeNotes: (output: ModelMatrices, options: DecodeOptions) => NoteEvent[];
}

let enginePromise: Promise<Engine> | null = null;
let transcriber: Transcriber | null = null;
let loadToken = 0;
let seekHeld = false;
let raf = 0;
let audioName = '';
let sampleRate = 0;
let notes: NoteEvent[] = [];
let history = new EditHistory([]);
let selectedId: string | null = null;
let gestureBase: NoteEvent[] | null = null;
let dragging = false;
let bpm = 120;
let keySignature = 'D';
let meter: TimeSignature = { beats: 4, beatValue: 4 };
let bpmTouched = false;
let keyTouched = false;
let transcribeState: 'idle' | 'running' | 'done' | 'error' = 'idle';
let knobTimer = 0;
let modelNotes: NoteEvent[] = [];
let notesDirty = false;
let settingsPending = false;
let recorder: MediaRecorder | null = null;
let recordStream: MediaStream | null = null;
let listenMode: ListenMode = 'both';

helperInput.value = readHelper();
helperInput.addEventListener('change', () => {
  const value = helperInput.value.trim();
  try {
    if (value) localStorage.setItem(HELPER_KEY, value);
    else localStorage.removeItem(HELPER_KEY);
  } catch {
    /* Private mode can reject storage. The field still works for this visit. */
  }
});

sampleButton.addEventListener('click', () => {
  void loadSample();
});
doubleStopButton.addEventListener('click', () => {
  void loadDoubleStop();
});
recordButton.addEventListener('click', () => {
  if (recorder && recorder.state === 'recording') {
    recorder.stop();
    return;
  }
  void startRecording();
});
fileInput.addEventListener('change', () => {
  const file = fileInput.files?.[0];
  fileInput.value = '';
  if (file) void loadFile(file);
});
urlForm.addEventListener('submit', (event) => {
  event.preventDefault();
  void loadUrl(urlInput.value);
});
playButton.addEventListener('click', () => {
  void togglePlayback();
});
playNotesButton.addEventListener('click', () => {
  void playNotes();
});
listenModeInput.addEventListener('change', () => {
  listenMode = listenModeFrom(listenModeInput.value);
  player.setListen(listenMode, Number(balanceInput.value));
});
balanceInput.addEventListener('input', () => {
  syncBalanceLabel();
  player.setListen(listenMode, Number(balanceInput.value));
});
speedInput.addEventListener('input', () => {
  applySpeed(Number(speedInput.value));
});
speedHalfButton.addEventListener('click', () => {
  applySpeed(0.5);
});
speedThreeQuarterButton.addEventListener('click', () => {
  applySpeed(0.75);
});
presetDefaultButton.addEventListener('click', () => {
  applyPreset(DEFAULT_DECODE);
});
presetFastButton.addEventListener('click', () => {
  applyPreset(FAST_DECODE);
});
noteLabelsInput.addEventListener('change', () => {
  staff.setNoteLabels(noteLabelsInput.checked);
});
seekInput.addEventListener('pointerdown', () => {
  seekHeld = true;
});
seekInput.addEventListener('pointerup', () => {
  seekHeld = false;
});
seekInput.addEventListener('pointercancel', () => {
  seekHeld = false;
});
seekInput.addEventListener('input', () => {
  const time = (Number(seekInput.value) / 1000) * player.duration;
  player.seek(time);
  paint(time, false);
});

for (const input of [onsetInput, frameInput, minLengthInput]) {
  input.addEventListener('input', scheduleDecode);
}
ghostInput.addEventListener('change', scheduleDecode);
rangeInput.addEventListener('change', scheduleDecode);
applyButton.addEventListener('click', () => {
  void redecode(true);
});
exportMidiButton.addEventListener('click', () => {
  void exportMidi();
});
exportXmlButton.addEventListener('click', exportMusicXml);
bpmInput.addEventListener('input', () => {
  bpmTouched = true;
  const value = Number(bpmInput.value);
  if (!(value >= 40 && value <= 240)) return;
  bpm = value;
  spectrogram.setDefaultDuration(eighthNote());
  renderScore();
  if (transcribeState === 'done') setStatus(describeClip());
});
keySelect.addEventListener('change', () => {
  keyTouched = true;
  keySignature = keySelect.value;
  renderScore();
  if (transcribeState === 'done') setStatus(describeClip());
});
meterSelect.addEventListener('change', () => {
  meter = meterFrom(meterSelect.value);
  renderScore();
});
undoButton.addEventListener('click', undo);
redoButton.addEventListener('click', redo);
deleteButton.addEventListener('click', deleteSelected);

spectrogram.onSeek = (time) => {
  player.seek(time);
  paint(player.currentTime, false);
};
spectrogram.onHover = (info) => {
  if (!info) {
    readout.textContent = 'Drag a box to correct it. Click empty space to add a note. The time ruler seeks.';
    return;
  }
  const note = info.noteId ? notes.find((item) => item.id === info.noteId) : undefined;
  if (note) {
    const confidence = note.confidence == null ? '' : ` · ${Math.round(note.confidence * 100)}%`;
    readout.textContent = `${formatTime(note.start)} · ${midiToNoteName(note.pitches[0] ?? info.midi)} · ${note.duration.toFixed(2)}s${confidence}`;
    return;
  }
  readout.textContent = `${formatTime(info.time)} · ${midiToNoteName(info.midi)} · ${info.frequency.toFixed(1)} Hz`;
};
spectrogram.onSelect = (id) => {
  selectedId = id;
  updateButtons();
};
spectrogram.onEdit = (edit, phase) => {
  if (phase === 'start') {
    gestureBase = notes;
    dragging = true;
    selectedId = edit.id;
    spectrogram.setNotes(toBoxes(notes), selectedId);
    updateButtons();
    return;
  }
  if (phase === 'cancel') {
    dragging = false;
    if (gestureBase) notes = gestureBase;
    gestureBase = null;
    spectrogram.setNotes(toBoxes(notes), selectedId);
    updateButtons();
    return;
  }
  const source = gestureBase ?? notes;
  const next = applyEdit(source, edit);
  if (phase === 'preview') {
    notes = next.notes;
    spectrogram.setNotes(toBoxes(notes), selectedId);
    return;
  }
  dragging = false;
  gestureBase = null;
  selectedId = next.selectedId;
  showNotes(next.notes, 'commit');
};

player.onEnded = () => {
  syncTransportLabels();
  paint(player.currentTime, false);
};

window.addEventListener('keydown', (event) => {
  const target = event.target;
  if (target instanceof HTMLElement && target.closest('input, textarea, select, button')) return;
  if ((event.metaKey || event.ctrlKey) && event.code === 'KeyZ') {
    event.preventDefault();
    if (event.shiftKey) redo();
    else undo();
    return;
  }
  if ((event.metaKey || event.ctrlKey) && event.code === 'KeyY') {
    event.preventDefault();
    redo();
    return;
  }
  if (event.code === 'Space') {
    event.preventDefault();
    void togglePlayback();
    return;
  }
  if (event.code === 'Delete' || event.code === 'Backspace') {
    event.preventDefault();
    deleteSelected();
    return;
  }
  const step = 60 / bpm / 4;
  if (selectedId && event.code === 'ArrowUp') {
    event.preventDefault();
    showNotes(nudgeNote(notes, selectedId, 1, 0, player.duration), 'commit');
    return;
  }
  if (selectedId && event.code === 'ArrowDown') {
    event.preventDefault();
    showNotes(nudgeNote(notes, selectedId, -1, 0, player.duration), 'commit');
    return;
  }
  if (selectedId && event.shiftKey && event.code === 'ArrowLeft') {
    event.preventDefault();
    showNotes(nudgeNoteLength(notes, selectedId, -step, player.duration), 'commit');
    return;
  }
  if (selectedId && event.shiftKey && event.code === 'ArrowRight') {
    event.preventDefault();
    showNotes(nudgeNoteLength(notes, selectedId, step, player.duration), 'commit');
    return;
  }
  if (selectedId && event.code === 'ArrowLeft') {
    event.preventDefault();
    showNotes(nudgeNote(notes, selectedId, 0, -step, player.duration), 'commit');
    return;
  }
  if (selectedId && event.code === 'ArrowRight') {
    event.preventDefault();
    showNotes(nudgeNote(notes, selectedId, 0, step, player.duration), 'commit');
    return;
  }
  if (event.code === 'ArrowLeft') {
    event.preventDefault();
    player.seek(player.currentTime - 0.25);
    paint(player.currentTime, false);
  } else if (event.code === 'ArrowRight') {
    event.preventDefault();
    player.seek(player.currentTime + 0.25);
    paint(player.currentTime, false);
  }
});

let dragDepth = 0;
window.addEventListener('dragenter', (event) => {
  if (!dragHasFiles(event)) return;
  event.preventDefault();
  dragDepth += 1;
  drop.hidden = false;
});
window.addEventListener('dragover', (event) => {
  if (!dragHasFiles(event)) return;
  event.preventDefault();
});
window.addEventListener('dragleave', () => {
  dragDepth = Math.max(0, dragDepth - 1);
  if (dragDepth === 0) drop.hidden = true;
});
window.addEventListener('drop', (event) => {
  if (!dragHasFiles(event)) return;
  event.preventDefault();
  dragDepth = 0;
  drop.hidden = true;
  const file = event.dataTransfer?.files?.[0];
  if (file) void loadFile(file);
});

window.addEventListener('resize', () => staff.resize());

async function boot(): Promise<void> {
  await document.fonts.load('16px Bravura');
  await document.fonts.load('16px Academico');
  await document.fonts.ready;
  syncKnobLabels();
  syncBalanceLabel();
  applySpeed(1);
  staff.setNoteLabels(noteLabelsInput.checked);
  spectrogram.setDefaultDuration(eighthNote());
  if (new URLSearchParams(location.search).get('eval') === '1') {
    await runPageEvaluation();
    return;
  }
  scheduleAds();
  await loadSample();
}

function scheduleAds(): void {
  const start = () => {
    void import('./ads/mount')
      .then((mod) => {
        mod.mountAds();
      })
      .catch(() => {
        /* A failed ad chunk must not affect transcription. */
      });
  };
  if (typeof requestIdleCallback === 'function') requestIdleCallback(start, { timeout: 8000 });
  else window.setTimeout(start, 1500);
}

async function runPageEvaluation(): Promise<void> {
  setBusy('Loading the transcription model…', 0);
  setStatus('Running the transcription evaluation…');
  try {
    const { runEvaluation } = await import('./eval/browser');
    const report = await runEvaluation((message) => {
      setStatus(message);
      const match = message.match(/(\d+)%/);
      setBusy(message, match ? Number(match[1]) / 100 : 0);
    });
    document.documentElement.dataset.eval = JSON.stringify(report);
    setBusy(null);
    setStatus('Evaluation finished.');
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Evaluation failed.';
    document.documentElement.dataset.evalError = message;
    setBusy(null);
    fail(message);
  }
}

async function loadSample(): Promise<void> {
  const token = ++loadToken;
  setStatus('Synthesizing a sample melody…');
  const tone = synthesizeSampleMelody();
  await useBuffer(bufferFromSynth(tone), 'Sample melody', token);
}

async function loadDoubleStop(): Promise<void> {
  const token = ++loadToken;
  setStatus('Synthesizing an A4 and E5 double-stop…');
  await useBuffer(bufferFromSynth(synthesizeDoubleStop()), 'Double-stop A4 + E5', token);
}

function bufferFromSynth(tone: SynthBuffer): AudioBuffer {
  const buffer = player.context.createBuffer(1, tone.samples.length, tone.sampleRate);
  buffer.copyToChannel(new Float32Array(tone.samples), 0);
  return buffer;
}

async function loadFile(file: File): Promise<void> {
  const token = ++loadToken;
  setStatus(`Reading ${file.name}…`);
  try {
    const data = await readAudioFile(file);
    if (token !== loadToken) return;
    await useAudio(data, file.name, token);
  } catch (error) {
    if (token !== loadToken) return;
    fail(error instanceof Error ? error.message : 'Could not read that file.');
  }
}

async function loadUrl(input: string): Promise<void> {
  const token = ++loadToken;
  const helper = helperInput.value.trim() || null;
  try {
    const loaded = await loadRemoteAudio(input, helper, (message) => {
      if (token === loadToken) setStatus(message);
    });
    if (token !== loadToken) return;
    await useAudio(loaded.data, loaded.name, token);
  } catch (error) {
    if (token !== loadToken) return;
    helperDetails.open = true;
    fail(error instanceof Error ? error.message : 'Could not import that URL.');
  }
}

async function useAudio(data: ArrayBuffer, name: string, token: number): Promise<void> {
  if (looksLikeHtml(data)) {
    fail('That file looks like a web page, not audio.');
    return;
  }
  setStatus(`Decoding ${name}…`);
  performance.mark('a2s-decode-start');
  let buffer: AudioBuffer;
  try {
    buffer = await decodeAudio(player.context, data);
  } catch {
    fail('The browser could not decode that audio. Try MP3, WAV, OGG, FLAC, or M4A.');
    return;
  }
  performance.mark('a2s-decode-end');
  if (token !== loadToken) return;
  await useBuffer(buffer, name, token);
}

async function useBuffer(buffer: AudioBuffer, name: string, token: number): Promise<void> {
  audioName = name;
  sampleRate = buffer.sampleRate;
  bpmTouched = false;
  keyTouched = false;
  selectedId = null;
  gestureBase = null;
  dragging = false;
  notes = [];
  history.reset([]);
  player.load(buffer);
  playButton.disabled = false;
  seekInput.disabled = false;
  playButton.textContent = 'Play';
  paint(0, false);
  const viewport = makeViewport(buffer.duration, specScroll.clientWidth);
  spectrogram.setViewport(viewport);
  spectrogram.setPlayhead(0, false);
  spectrogram.setDefaultDuration(eighthNote());
  const mono = mixToMono(buffer);
  performance.mark('a2s-mix-end');
  beginTranscription(mono, buffer.sampleRate, token);
  try {
    const levels = await renderSpectrogram(mono, buffer.sampleRate, viewport, (fraction) => {
      if (token === loadToken && transcribeState === 'idle') {
        setStatus(`Drawing spectrogram for ${name}… ${Math.round(fraction * 100)}%`);
      }
    });
    if (token !== loadToken) return;
    spectrogram.setLevels(levels);
    performance.mark('a2s-spectrogram-end');
    if (token === loadToken && transcribeState === 'done') setStatus(describeClip());
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') return;
    if (token !== loadToken) return;
    setStatus(error instanceof Error ? error.message : 'Could not draw the spectrogram.', true);
  }
}

function beginTranscription(samples: Float32Array, rate: number, token: number): void {
  if (transcribeState === 'running') transcriber?.cancel();
  else transcriber?.clearOutput();
  transcribeState = 'running';
  setBusy('Loading the transcription model…', 0);
  setStatus('Loading the transcription model…');
  renderScore();
  void finishTranscription(samples, rate, token);
}

async function finishTranscription(samples: Float32Array, rate: number, token: number): Promise<void> {
  try {
    const engine = await ensureEngine();
    if (token !== loadToken) return;
    performance.mark('a2s-transcribe-start');
    const output = await engine.transcriber.transcribe(samples, rate, (progress) => {
      if (token !== loadToken) return;
      const label = progressText(audioName, progress);
      setStatus(label);
      setBusy(label, progress.fraction);
    });
    if (token !== loadToken) return;
    performance.mark('a2s-transcribe-end');
    const decoded = cleanupNotes(engine.decodeNotes(output, readOptions()), readCleanup());
    if (!bpmTouched) {
      bpm = estimateBpm(decoded);
      bpmInput.value = String(bpm);
    }
    if (!keyTouched) {
      keySignature = estimateKey(decoded);
      if ([...keySelect.options].some((option) => option.value === keySignature)) keySelect.value = keySignature;
    }
    spectrogram.setDefaultDuration(eighthNote());
    transcribeState = 'done';
    modelNotes = decoded;
    settingsPending = false;
    showNotes(decoded, 'reset');
  } catch (error) {
    if (token !== loadToken) return;
    if (error instanceof DOMException && error.name === 'AbortError') return;
    transcribeState = 'error';
    fail(error instanceof Error ? error.message : 'Transcription failed.');
    renderScore();
  } finally {
    if (token === loadToken) setBusy(null);
  }
}

function ensureEngine(): Promise<Engine> {
  if (!enginePromise) {
    enginePromise = Promise.all([import('./transcribe/client'), import('./transcribe/decode')]).then(
      ([client, decode]) => {
        transcriber = client.createTranscriber();
        return { transcriber, decodeNotes: decode.modelOutputToNotes };
      },
    );
  }
  return enginePromise;
}

function scheduleDecode(): void {
  syncKnobLabels();
  window.clearTimeout(knobTimer);
  knobTimer = window.setTimeout(() => {
    void redecode(false);
  }, 60);
}

async function redecode(force: boolean): Promise<void> {
  const token = loadToken;
  const engine = await ensureEngine();
  if (token !== loadToken || transcribeState === 'running') return;
  const output: ModelMatrices | null = engine.transcriber.output();
  if (!output) return;
  if (notesDirty && !force) {
    settingsPending = true;
    applyButton.hidden = false;
    settingsNote.hidden = false;
    setStatus('These notes were edited. Apply settings to replace them with the model output.');
    return;
  }
  const next = cleanupNotes(engine.decodeNotes(output, readOptions()), readCleanup());
  if (token !== loadToken) return;
  modelNotes = next;
  settingsPending = false;
  showNotes(next, 'reset');
}

function readOptions(): DecodeOptions {
  return {
    onsetThreshold: Number(onsetInput.value) || DEFAULT_DECODE.onsetThreshold,
    frameThreshold: Number(frameInput.value) || DEFAULT_DECODE.frameThreshold,
    minNoteLengthMs: Number(minLengthInput.value) || DEFAULT_DECODE.minNoteLengthMs,
  };
}

function readCleanup(): CleanupOptions {
  return { suppressGhosts: ghostInput.checked, fiddleRange: rangeInput.checked };
}

function showNotes(next: NoteEvent[], mode: 'reset' | 'commit'): void {
  if (mode === 'commit' && sameMusic(history.current, next)) notes = history.current;
  else {
    notes = next;
    if (mode === 'reset') history.reset(next);
    else history.commit(next);
  }
  if (selectedId && !notes.some((note) => note.id === selectedId)) selectedId = null;
  notesDirty = !sameMusic(notes, modelNotes);
  if (!notesDirty) settingsPending = false;
  syncNoteDataset();
  spectrogram.setNotes(toBoxes(notes), selectedId);
  player.setNotes(notes);
  renderScore();
  updateButtons();
  if (transcribeState !== 'running') setStatus(describeClip());
}

function renderScore(): void {
  if (notes.length === 0) {
    const text =
      transcribeState === 'running'
        ? 'Transcribing… the staff fills in when the notes are ready.'
        : transcribeState === 'error'
          ? statusEl.textContent || 'Transcription failed. The message above has the details.'
          : transcribeState === 'done'
            ? 'No notes at these settings. Lower the onset or frame threshold, or click the spectrogram to add a note.'
            : 'Notes show up here after the clip is transcribed.';
    staff.showMessage(text, transcribeState === 'error' ? 'error' : 'wait');
    return;
  }
  staff.setScore(currentScore());
  staff.setActiveTime(player.currentTime);
}

function currentScore(): Score {
  return { notes, bpm, timeSignature: meter, keySignature };
}

function applyEdit(source: NoteEvent[], edit: NoteEdit): { notes: NoteEvent[]; selectedId: string | null } {
  const limit = player.duration;
  if (edit.type === 'move' && edit.id) {
    return { notes: moveNote(source, edit.id, edit.start, edit.pitch, limit), selectedId: edit.id };
  }
  if (edit.type === 'resize-start' && edit.id) {
    return { notes: resizeNoteStart(source, edit.id, edit.start), selectedId: edit.id };
  }
  if (edit.type === 'resize-end' && edit.id) {
    return { notes: resizeNoteEnd(source, edit.id, edit.start + edit.duration, limit), selectedId: edit.id };
  }
  if (edit.type === 'add') {
    const added = addNote(source, { start: edit.start, duration: Math.max(0.05, edit.duration), pitch: edit.pitch }, limit);
    return { notes: added.notes, selectedId: added.id };
  }
  return { notes: source, selectedId };
}

function undo(): void {
  if (dragging || !history.canUndo) return;
  notes = history.undo();
  if (selectedId && !notes.some((note) => note.id === selectedId)) selectedId = null;
  notesDirty = !sameMusic(notes, modelNotes);
  if (!notesDirty) settingsPending = false;
  syncNoteDataset();
  spectrogram.setNotes(toBoxes(notes), selectedId);
  player.setNotes(notes);
  renderScore();
  updateButtons();
  setStatus(describeClip());
}

function redo(): void {
  if (dragging || !history.canRedo) return;
  notes = history.redo();
  if (selectedId && !notes.some((note) => note.id === selectedId)) selectedId = null;
  notesDirty = !sameMusic(notes, modelNotes);
  if (!notesDirty) settingsPending = false;
  syncNoteDataset();
  spectrogram.setNotes(toBoxes(notes), selectedId);
  player.setNotes(notes);
  renderScore();
  updateButtons();
  setStatus(describeClip());
}

function deleteSelected(): void {
  if (dragging || !selectedId) return;
  const next = deleteNote(notes, selectedId);
  selectedId = null;
  showNotes(next, 'commit');
}

function syncNoteDataset(): void {
  staffRoot.dataset.notes = notes
    .map((note) => `${note.pitches.join('.')}:${note.start.toFixed(2)}:${note.duration.toFixed(2)}`)
    .join(',');
}

function toBoxes(list: NoteEvent[]): SpectrogramNote[] {
  return list.flatMap((note) =>
    note.pitches.map((pitch, index) => ({
      id: note.pitches.length === 1 ? note.id : `${note.id}:${index}`,
      pitch,
      start: note.start,
      duration: note.duration,
      confidence: note.confidence,
    })),
  );
}

function describeClip(): string {
  const chords = prepareForStaff(notes).filter((note) => note.pitches.length > 1).length;
  const key = KEY_LABELS[keySignature] ?? keySignature;
  const noteLabel = notes.length === 1 ? '1 note' : `${notes.length} notes`;
  const chordLabel = chords === 1 ? '1 chord' : `${chords} chords`;
  let voices = '';
  if (bpm > 0) {
    try {
      if (buildVoices(currentScore()).some((measure) => measure.length > 1)) voices = ' · 2 voices';
    } catch {
      voices = '';
    }
  }
  return `${audioName} · ${formatTime(player.duration)} · ${sampleRate} Hz · ${noteLabel} · ${chordLabel}${voices} · ${key} · ${bpm} BPM`;
}

function progressText(name: string, progress: TranscribeProgress): string {
  const percent = Math.round(progress.fraction * 100);
  if (progress.stage === 'model') {
    return `Loading the transcription model… ${percent}%. The weights stay in this browser.`;
  }
  if (progress.stage === 'infer') return `Transcribing ${name}… ${percent}%`;
  return 'Preparing transcription…';
}

function setBusy(label: string | null, fraction?: number): void {
  if (label == null) {
    busyEl.hidden = true;
    document.body.removeAttribute('aria-busy');
    return;
  }
  busyEl.hidden = false;
  busyLabel.textContent = label;
  if (fraction != null && Number.isFinite(fraction)) progressEl.value = Math.min(1, Math.max(0, fraction));
  document.body.setAttribute('aria-busy', 'true');
}

function eighthNote(): number {
  return Math.min(0.5, Math.max(0.08, 30 / bpm));
}

function syncKnobLabels(): void {
  onsetValue.textContent = Number(onsetInput.value).toFixed(2);
  frameValue.textContent = Number(frameInput.value).toFixed(2);
  minLengthValue.textContent = `${Math.round(Number(minLengthInput.value))} ms`;
}

function applyPreset(options: DecodeOptions): void {
  onsetInput.value = String(options.onsetThreshold);
  frameInput.value = String(options.frameThreshold);
  minLengthInput.value = String(options.minNoteLengthMs);
  scheduleDecode();
}

function applySpeed(speed: number): void {
  const next = clampSpeed(speed);
  speedInput.value = String(next);
  speedValue.textContent = `${next.toFixed(2)}×`;
  player.setSpeed(next);
}

function syncBalanceLabel(): void {
  const balance = Number(balanceInput.value);
  const audio = Math.round((1 - balance) * 100);
  const notesShare = Math.round(balance * 100);
  balanceValue.textContent = `${audio}/${notesShare}`;
}

function listenModeFrom(value: string): ListenMode {
  if (value === 'audio' || value === 'notes') return value;
  return 'both';
}

function updateButtons(): void {
  undoButton.disabled = !history.canUndo;
  redoButton.disabled = !history.canRedo;
  deleteButton.disabled = !selectedId;
  playNotesButton.disabled = player.duration <= 0 || notes.length === 0;
  const blocked = notes.length === 0;
  exportMidiButton.disabled = blocked;
  exportXmlButton.disabled = blocked;
  applyButton.hidden = !(notesDirty && settingsPending);
  settingsNote.hidden = applyButton.hidden;
}

async function exportMidi(): Promise<void> {
  if (notes.length === 0) return;
  const { notesToMidi } = await import('./notation/midi');
  const bytes = notesToMidi(notes, currentScore(), audioName || 'Transcription');
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  download(copy, `${fileStem(audioName)}.mid`, 'audio/midi');
}

function exportMusicXml(): void {
  if (notes.length === 0) return;
  const xml = scoreToMusicXml(currentScore(), audioName || 'Transcription');
  download(xml, `${fileStem(audioName)}.musicxml`, 'application/vnd.recordare.musicxml+xml');
}

function download(data: BlobPart, filename: string, type: string): void {
  const blob = new Blob([data], { type });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

function fileStem(name: string): string {
  const stem = name.replace(/\.[a-z0-9]+$/i, '').trim();
  return (stem || 'transcription').replace(/[^\w.-]+/g, '_');
}

async function startRecording(): Promise<void> {
  if (!navigator.mediaDevices?.getUserMedia) {
    setStatus('This browser cannot record from the microphone.', true);
    return;
  }
  try {
    recordStream = await navigator.mediaDevices.getUserMedia({ audio: true });
  } catch {
    setStatus('The browser did not allow the microphone.', true);
    return;
  }
  const chunks: Blob[] = [];
  const mimeType = MediaRecorder.isTypeSupported('audio/webm') ? 'audio/webm' : undefined;
  recorder = new MediaRecorder(recordStream, mimeType ? { mimeType } : undefined);
  recorder.ondataavailable = (event) => {
    if (event.data.size > 0) chunks.push(event.data);
  };
  recorder.onstop = () => {
    recordStream?.getTracks().forEach((track) => track.stop());
    recordStream = null;
    recordButton.textContent = 'Record';
    recordButton.setAttribute('aria-pressed', 'false');
    const blob = new Blob(chunks, { type: recorder?.mimeType || 'audio/webm' });
    recorder = null;
    void blob.arrayBuffer().then((data) => {
      const token = ++loadToken;
      void useAudio(data, 'Microphone', token);
    });
  };
  recorder.start();
  recordButton.textContent = 'Stop';
  recordButton.setAttribute('aria-pressed', 'true');
  setStatus('Recording from the microphone. Press Stop to transcribe it.');
}

function meterFrom(value: string): TimeSignature {
  const [beats, beatValue] = value.split('/').map(Number);
  if (!beats || !beatValue) return { beats: 4, beatValue: 4 };
  return { beats, beatValue };
}

async function togglePlayback(): Promise<void> {
  if (player.duration <= 0) return;
  await player.toggle();
  syncTransportLabels();
  if (player.isPlaying) startClock();
  else paint(player.currentTime, false);
}

async function playNotes(): Promise<void> {
  if (player.duration <= 0 || notes.length === 0) return;
  const wasAudioOnly = listenMode === 'audio';
  if (wasAudioOnly) {
    listenMode = 'notes';
    listenModeInput.value = 'notes';
    player.setListen('notes', Number(balanceInput.value));
  }
  if (!player.isPlaying) await player.play();
  else if (!wasAudioOnly) player.pause();
  syncTransportLabels();
  if (player.isPlaying) startClock();
  else paint(player.currentTime, false);
}

function syncTransportLabels(): void {
  const playing = player.isPlaying;
  playButton.textContent = playing ? 'Pause' : 'Play';
  playNotesButton.textContent = playing ? 'Pause' : 'Play notes';
  playButton.setAttribute('aria-pressed', playing ? 'true' : 'false');
  playNotesButton.setAttribute('aria-pressed', playing ? 'true' : 'false');
}

function startClock(): void {
  cancelAnimationFrame(raf);
  const tick = () => {
    paint(player.currentTime, true);
    if (player.isPlaying) raf = requestAnimationFrame(tick);
  };
  raf = requestAnimationFrame(tick);
}

function paint(time: number, follow: boolean): void {
  const duration = player.duration;
  clock.textContent = `${formatTime(time)} / ${formatTime(duration)}`;
  if (!seekHeld && duration > 0) seekInput.value = String(Math.round((time / duration) * 1000));
  spectrogram.setPlayhead(time, follow);
  staff.setActiveTime(time);
  syncTransportLabels();
}

function fail(message: string): void {
  setStatus(message, true);
  staff.showMessage(message, 'error');
}

function setStatus(message: string, isError = false): void {
  statusEl.textContent = message;
  statusEl.classList.toggle('error', isError);
  if (isError && transcribeState !== 'done') staff.showMessage(message, 'error');
}

function readHelper(): string {
  try {
    return localStorage.getItem(HELPER_KEY) ?? '';
  } catch {
    return '';
  }
}

function dragHasFiles(event: DragEvent): boolean {
  return Array.from(event.dataTransfer?.types ?? []).includes('Files');
}

function mustGet<T extends HTMLElement>(id: string): T {
  const element = document.getElementById(id);
  if (!element) throw new Error(`Missing #${id}`);
  return element as T;
}

void boot();
