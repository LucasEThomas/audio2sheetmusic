import { decodeAudio, looksLikeHtml, mixToMono } from './audio/buffer';
import { loadRemoteAudio, readAudioFile } from './audio/import';
import { AudioPlayer } from './audio/player';
import { formatTime } from './format';
import { demoScore } from './notation/demo';
import { createStaff } from './notation/staff';
import { midiToNoteName } from './notation/pitch';
import { makeViewport } from './spectrogram/scale';
import { createSpectrogram } from './spectrogram/view';
import { renderSpectrogram } from './spectrogram/workerClient';
import './styles.css';

const HELPER_KEY = 'audio2sheet.helper';
const SAMPLE_URL = `${import.meta.env.BASE_URL}short_fiddle_part.mp3`;

const sampleButton = mustGet<HTMLButtonElement>('sample');
const fileInput = mustGet<HTMLInputElement>('file');
const urlForm = mustGet<HTMLFormElement>('url-form');
const urlInput = mustGet<HTMLInputElement>('url');
const helperDetails = mustGet<HTMLDetailsElement>('helper-details');
const helperInput = mustGet<HTMLInputElement>('helper');
const statusEl = mustGet<HTMLParagraphElement>('status');
const playButton = mustGet<HTMLButtonElement>('play');
const seekInput = mustGet<HTMLInputElement>('seek');
const clock = mustGet<HTMLSpanElement>('clock');
const readout = mustGet<HTMLSpanElement>('readout');
const drop = mustGet<HTMLDivElement>('drop');
const staffRoot = mustGet<HTMLDivElement>('staff');
const specScroll = mustGet<HTMLDivElement>('spec-scroll');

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

let loadToken = 0;
let seekHeld = false;
let raf = 0;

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

spectrogram.onSeek = (time) => {
  player.seek(time);
  paint(player.currentTime, false);
};
spectrogram.onHover = (info) => {
  if (!info) {
    readout.textContent = 'Click the spectrogram to seek. The pitch under the cursor is the scale later editing will use.';
    return;
  }
  readout.textContent = `${formatTime(info.time)} · ${midiToNoteName(info.midi)} · ${info.frequency.toFixed(1)} Hz`;
};

player.onEnded = () => {
  playButton.textContent = 'Play';
  paint(player.currentTime, false);
};

window.addEventListener('keydown', (event) => {
  const target = event.target;
  if (target instanceof HTMLElement && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return;
  if (event.code === 'Space') {
    event.preventDefault();
    void togglePlayback();
  } else if (event.code === 'ArrowLeft') {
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
  try {
    staff.setScore(demoScore);
  } catch (error) {
    setStatus(error instanceof Error ? error.message : 'Could not draw the staff.', true);
  }
  await loadSample();
}

async function loadSample(): Promise<void> {
  const token = ++loadToken;
  setStatus('Loading the sample clip…');
  try {
    const response = await fetch(SAMPLE_URL);
    if (!response.ok) throw new Error(`Sample request failed (HTTP ${response.status}).`);
    const data = await response.arrayBuffer();
    if (token !== loadToken) return;
    await useAudio(data, 'short_fiddle_part.mp3', token);
  } catch (error) {
    if (token !== loadToken) return;
    setStatus(error instanceof Error ? error.message : 'Could not load the sample.', true);
  }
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
    setStatus(error instanceof Error ? error.message : 'Could not read that file.', true);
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
    setStatus(error instanceof Error ? error.message : 'Could not import that URL.', true);
  }
}

async function useAudio(data: ArrayBuffer, name: string, token: number): Promise<void> {
  if (looksLikeHtml(data)) {
    setStatus('That file looks like a web page, not audio.', true);
    return;
  }
  setStatus(`Decoding ${name}…`);
  let buffer: AudioBuffer;
  try {
    buffer = await decodeAudio(player.context, data);
  } catch {
    setStatus('The browser could not decode that audio. Try MP3, WAV, OGG, FLAC, or M4A.', true);
    return;
  }
  if (token !== loadToken) return;
  player.load(buffer);
  playButton.disabled = false;
  seekInput.disabled = false;
  playButton.textContent = 'Play';
  paint(0, false);
  const viewport = makeViewport(buffer.duration, specScroll.clientWidth);
  spectrogram.setViewport(viewport);
  spectrogram.setPlayhead(0, false);
  setStatus(`Drawing spectrogram for ${name}…`);
  try {
    const levels = await renderSpectrogram(mixToMono(buffer), buffer.sampleRate, viewport, (fraction) => {
      if (token === loadToken) setStatus(`Drawing spectrogram for ${name}… ${Math.round(fraction * 100)}%`);
    });
    if (token !== loadToken) return;
    spectrogram.setLevels(levels);
    setStatus(`${name} · ${formatTime(buffer.duration)} · ${buffer.sampleRate} Hz`);
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') return;
    setStatus(error instanceof Error ? error.message : 'Could not draw the spectrogram.', true);
  }
}

async function togglePlayback(): Promise<void> {
  if (player.duration <= 0) return;
  await player.toggle();
  playButton.textContent = player.isPlaying ? 'Pause' : 'Play';
  if (player.isPlaying) startClock();
  else paint(player.currentTime, false);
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
  playButton.setAttribute('aria-pressed', player.isPlaying ? 'true' : 'false');
}

function setStatus(message: string, isError = false): void {
  statusEl.textContent = message;
  statusEl.classList.toggle('error', isError);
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
