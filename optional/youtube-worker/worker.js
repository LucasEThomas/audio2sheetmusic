/**
 * Optional Cloudflare Worker. It only accepts YouTube links.
 *
 * YouTube blocks many datacenter addresses with "Sign in to confirm you're not
 * a bot", and some clients return signed URLs this worker cannot decipher.
 * When that happens the response is JSON and the page shows it. The local
 * yt-dlp helper is the reliable path. Do not turn this into an open proxy.
 */
const PLAYER_KEY = 'AIzaSyAO_FJ2SlqU8Q4STEHLGCilw_Y9_11qcW8';
const MAX_BYTES = 40 * 1024 * 1024;

const CLIENTS = [
  {
    clientName: 'IOS',
    clientVersion: '20.11.3',
    deviceMake: 'Apple',
    deviceModel: 'iPhone16,2',
    osName: 'iOS',
    osVersion: '18.2.1.22C161',
    hl: 'en',
    gl: 'US',
    userAgent: 'com.google.ios.youtube/20.11.3 (iPhone16,2; U; CPU iOS 18_2_1 like Mac OS X)',
  },
  {
    clientName: 'ANDROID',
    clientVersion: '20.10.38',
    androidSdkVersion: 34,
    hl: 'en',
    gl: 'US',
    userAgent: 'com.google.android.youtube/20.10.38 (Linux; U; Android 14) gzip',
  },
];

const YOUTUBE_HOSTS = new Set([
  'youtube.com',
  'm.youtube.com',
  'music.youtube.com',
  'youtu.be',
  'youtube-nocookie.com',
]);

export function youtubeVideoId(value) {
  let url;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  const host = url.hostname.toLowerCase().replace(/\.$/, '').replace(/^www\./, '');
  if (!YOUTUBE_HOSTS.has(host)) return null;
  if (host === 'youtu.be') return validId(url.pathname.split('/').filter(Boolean)[0] ?? '');
  if (url.pathname === '/watch') return validId(url.searchParams.get('v') ?? '');
  const parts = url.pathname.split('/').filter(Boolean);
  if (parts[0] === 'shorts' || parts[0] === 'embed' || parts[0] === 'live' || parts[0] === 'v') {
    return validId(parts[1] ?? '');
  }
  return null;
}

function validId(id) {
  return /^[A-Za-z0-9_-]{11}$/.test(id) ? id : null;
}

/** Pick the highest-bitrate audio format that already has a direct URL. */
export function pickAudioFormat(player) {
  const status = player?.playabilityStatus?.status;
  if (status && status !== 'OK') {
    const reason = player.playabilityStatus.reason || status;
    return { error: `YouTube refused this video (${status}: ${reason}).` };
  }
  const formats = [...(player?.streamingData?.adaptiveFormats ?? []), ...(player?.streamingData?.formats ?? [])];
  const audio = formats
    .filter((format) => typeof format.mimeType === 'string' && format.mimeType.startsWith('audio/') && format.url)
    .sort((a, b) => (b.bitrate ?? 0) - (a.bitrate ?? 0));
  if (audio.length > 0) return { url: audio[0].url, mimeType: audio[0].mimeType };
  if (formats.some((format) => format.signatureCipher || format.cipher)) {
    return {
      error: 'YouTube only returned signed stream URLs. This worker cannot decipher them. Use the local yt-dlp helper.',
    };
  }
  return { error: 'YouTube did not return a direct audio URL.' };
}

export function isAllowedMediaHost(value) {
  try {
    const host = new URL(value).hostname.toLowerCase();
    return host === 'googlevideo.com' || host.endsWith('.googlevideo.com') || host === 'youtube.com' || host.endsWith('.youtube.com');
  } catch {
    return false;
  }
}

async function resolveAudio(videoId) {
  let lastError = 'YouTube did not return audio.';
  for (const client of CLIENTS) {
    const { userAgent, ...context } = client;
    const response = await fetch(
      `https://www.youtube.com/youtubei/v1/player?key=${PLAYER_KEY}&prettyPrint=false`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Origin: 'https://www.youtube.com',
          Referer: 'https://www.youtube.com/',
          'User-Agent': userAgent,
        },
        body: JSON.stringify({
          videoId,
          context: { client: context },
          contentCheckOk: true,
          racyCheckOk: true,
        }),
      },
    );
    if (!response.ok) {
      lastError = `YouTube player API returned HTTP ${response.status}.`;
      continue;
    }
    const picked = pickAudioFormat(await response.json());
    if (picked.url) return picked;
    lastError = picked.error;
  }
  return { error: lastError };
}

async function readCapped(response) {
  const declared = Number(response.headers.get('content-length') || 0);
  if (declared > MAX_BYTES) throw new Error('That audio is over 40 MB.');
  if (!response.body) throw new Error('The audio host returned an empty body.');
  const reader = response.body.getReader();
  const chunks = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > MAX_BYTES) {
      await reader.cancel();
      throw new Error('That audio is over 40 MB.');
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return bytes;
}

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
  'Access-Control-Allow-Headers': '*',
};

function json(status, error) {
  return new Response(JSON.stringify({ error }), {
    status,
    headers: { ...CORS, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
  });
}

export default {
  async fetch(request) {
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
    if (request.method !== 'GET') return json(405, 'Use GET.');
    const mediaUrl = new URL(request.url).searchParams.get('url');
    if (!mediaUrl) return json(400, 'Missing url query parameter.');
    const videoId = youtubeVideoId(mediaUrl);
    if (!videoId) {
      return json(400, 'This worker only accepts YouTube links. The browser fetches ordinary audio files itself.');
    }
    try {
      const picked = await resolveAudio(videoId);
      if (!picked.url) return json(502, picked.error || 'YouTube did not return audio.');
      if (!isAllowedMediaHost(picked.url)) return json(502, 'Refusing to proxy a host that is not YouTube.');
      const upstream = await fetch(picked.url, {
        headers: { 'User-Agent': 'Mozilla/5.0', Referer: 'https://www.youtube.com/' },
      });
      if (!upstream.ok) return json(502, `The audio host returned HTTP ${upstream.status}.`);
      const bytes = await readCapped(upstream);
      return new Response(bytes, {
        headers: {
          ...CORS,
          'Content-Type': picked.mimeType || 'application/octet-stream',
          'Cache-Control': 'no-store',
        },
      });
    } catch (error) {
      return json(502, error instanceof Error ? error.message : 'The worker failed.');
    }
  },
};
