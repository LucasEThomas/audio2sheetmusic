import { looksLikeHtml } from './buffer';

export const MAX_AUDIO_BYTES = 40 * 1024 * 1024;

const YOUTUBE_HOSTS = new Set([
  'youtube.com',
  'm.youtube.com',
  'music.youtube.com',
  'youtu.be',
  'youtube-nocookie.com',
]);

export type ClassifiedUrl =
  | { kind: 'youtube'; videoId: string; url: string }
  | { kind: 'direct'; url: string }
  | { kind: 'invalid'; message: string };

export function classifyUrl(input: string): ClassifiedUrl {
  const trimmed = input.trim();
  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    return { kind: 'invalid', message: 'That is not a URL.' };
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    return { kind: 'invalid', message: 'Only http and https links can be imported.' };
  }
  const host = url.hostname.toLowerCase().replace(/\.$/, '').replace(/^www\./, '');
  if (YOUTUBE_HOSTS.has(host)) {
    const videoId = youtubeVideoId(url, host);
    if (!videoId) {
      return { kind: 'invalid', message: 'That looks like YouTube, but there is no video id in the link.' };
    }
    return { kind: 'youtube', videoId, url: url.toString() };
  }
  return { kind: 'direct', url: url.toString() };
}

export function youtubeVideoId(url: URL, host = url.hostname.replace(/^www\./, '')): string | null {
  if (host === 'youtu.be') {
    return validId(url.pathname.split('/').filter(Boolean)[0] ?? '');
  }
  if (url.pathname === '/watch' || url.pathname === '/watch/') {
    return validId(url.searchParams.get('v') ?? '');
  }
  const parts = url.pathname.split('/').filter(Boolean);
  if (parts[0] === 'shorts' || parts[0] === 'embed' || parts[0] === 'live' || parts[0] === 'v') {
    return validId(parts[1] ?? '');
  }
  return null;
}

export function helperRequestUrl(helperBase: string, mediaUrl: string): string {
  const endpoint = new URL(helperBase);
  endpoint.searchParams.set('url', mediaUrl);
  return endpoint.toString();
}

export function displayNameFromUrl(url: string): string {
  try {
    const parsed = new URL(url);
    const last = parsed.pathname.split('/').filter(Boolean).pop();
    return last ? decodeURIComponent(last) : parsed.hostname;
  } catch {
    return url;
  }
}

export async function readAudioFile(file: File): Promise<ArrayBuffer> {
  if (file.size > MAX_AUDIO_BYTES) {
    throw new Error('That file is over 40 MB. Trim it and try again.');
  }
  return file.arrayBuffer();
}

/**
 * Fetch a remote recording.
 * Direct files are requested by the browser. YouTube is never fetched directly:
 * YouTube does not send CORS headers, and the media URLs are signed.
 * When `helper` is set, YouTube (and a CORS failure on a direct file) goes to
 * `GET {helper}?url=`.
 */
export async function loadRemoteAudio(
  input: string,
  helper: string | null,
  onStatus?: (message: string) => void,
): Promise<{ data: ArrayBuffer; name: string }> {
  const classified = classifyUrl(input);
  if (classified.kind === 'invalid') throw new Error(classified.message);

  if (classified.kind === 'youtube') {
    if (!helper) {
      throw new Error(
        'YouTube does not let a web page download its audio. Run the optional helper and paste its address, then import again.',
      );
    }
    onStatus?.(`Asking the helper for YouTube video ${classified.videoId}…`);
    const data = await fetchFromHelper(helper, classified.url);
    return { data, name: `YouTube ${classified.videoId}` };
  }

  onStatus?.('Fetching audio…');
  try {
    const data = await fetchDirect(classified.url);
    return { data, name: displayNameFromUrl(classified.url) };
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Could not fetch that URL.';
    const cors = message.includes('cross-origin') || message.includes('Failed to fetch');
    if (helper && cors) {
      onStatus?.('The browser was blocked, so the helper is fetching it…');
      const data = await fetchFromHelper(helper, classified.url);
      return { data, name: displayNameFromUrl(classified.url) };
    }
    throw error instanceof Error ? error : new Error(message);
  }
}

async function fetchDirect(url: string): Promise<ArrayBuffer> {
  let response: Response;
  try {
    response = await fetch(url, { mode: 'cors' });
  } catch {
    throw new Error(
      'The browser could not read that URL. The host has to allow cross-origin access, or you can run the optional helper and import again.',
    );
  }
  if (!response.ok) throw new Error(`The server responded with HTTP ${response.status}.`);
  return readResponse(response);
}

async function fetchFromHelper(helper: string, mediaUrl: string): Promise<ArrayBuffer> {
  let endpoint: string;
  try {
    endpoint = helperRequestUrl(helper, mediaUrl);
  } catch {
    throw new Error('The helper address is not a valid URL.');
  }
  let response: Response;
  try {
    response = await fetch(endpoint, { mode: 'cors' });
  } catch {
    throw new Error('Could not reach the helper. Is it running, and is the address correct?');
  }
  const type = response.headers.get('content-type') ?? '';
  if (!response.ok || type.includes('application/json') || type.includes('text/plain')) {
    const text = await response.text();
    let message = text;
    try {
      const body = JSON.parse(text) as { error?: string };
      if (body.error) message = body.error;
    } catch {
      /* The body was not JSON. */
    }
    throw new Error(message || `The helper responded with HTTP ${response.status}.`);
  }
  return readResponse(response);
}

async function readResponse(response: Response): Promise<ArrayBuffer> {
  const declared = Number(response.headers.get('content-length') || 0);
  if (declared > MAX_AUDIO_BYTES) throw new Error('That file is over 40 MB. Trim it and try again.');
  const data = await response.arrayBuffer();
  if (data.byteLength > MAX_AUDIO_BYTES) throw new Error('That file is over 40 MB. Trim it and try again.');
  if (data.byteLength < 16) throw new Error('The response was empty.');
  if (looksLikeHtml(data)) throw new Error('That URL returned a web page, not an audio file.');
  return data;
}

function validId(id: string): string | null {
  return /^[A-Za-z0-9_-]{11}$/.test(id) ? id : null;
}
