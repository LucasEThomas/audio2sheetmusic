#!/usr/bin/env node
/**
 * Optional local helper for audio this page cannot fetch itself.
 *
 * Listens on 127.0.0.1 only. YouTube links are downloaded with yt-dlp.
 * Any other http(s) URL is fetched server-side, which is what unblocks a
 * file host that omits Access-Control-Allow-Origin.
 *
 * Do not expose this process to the network. It will fetch whatever URL you
 * paste into the page.
 */
import { spawn } from 'node:child_process';
import http from 'node:http';
import { pathToFileURL } from 'node:url';

export const MAX_BYTES = 40 * 1024 * 1024;

const YOUTUBE_HOSTS = new Set([
  'youtube.com',
  'm.youtube.com',
  'music.youtube.com',
  'youtu.be',
  'youtube-nocookie.com',
]);

export function isYouTubeUrl(value) {
  try {
    const url = new URL(value);
    const host = url.hostname.toLowerCase().replace(/\.$/, '').replace(/^www\./, '');
    return YOUTUBE_HOSTS.has(host);
  } catch {
    return false;
  }
}

export function startHelper(options = {}) {
  const host = options.host ?? '127.0.0.1';
  const port = options.port ?? Number(process.env.PORT || 8787);
  const ytDlp = options.ytDlp ?? process.env.YT_DLP_PATH ?? 'yt-dlp';
  const server = http.createServer((request, response) => {
    void handle(request, response, ytDlp);
  });
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, host, () => {
      const address = server.address();
      resolve({
        server,
        host,
        port: typeof address === 'object' && address ? address.port : port,
      });
    });
  });
}

async function handle(request, response, ytDlp) {
  setCors(response);
  if (request.method === 'OPTIONS') {
    response.writeHead(204);
    response.end();
    return;
  }
  if (request.method !== 'GET') {
    sendJson(response, 405, 'Use GET.');
    return;
  }
  const requestUrl = new URL(request.url ?? '/', 'http://127.0.0.1');
  if (requestUrl.pathname === '/health') {
    response.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
    response.end(JSON.stringify({ ok: true }));
    return;
  }
  const mediaUrl = requestUrl.searchParams.get('url');
  if (!mediaUrl) {
    sendJson(response, 400, 'Missing url query parameter.');
    return;
  }
  let parsed;
  try {
    parsed = new URL(mediaUrl);
  } catch {
    sendJson(response, 400, 'That is not a URL.');
    return;
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    sendJson(response, 400, 'Only http and https URLs are allowed.');
    return;
  }
  try {
    const audio = isYouTubeUrl(mediaUrl) ? await downloadYouTube(ytDlp, mediaUrl) : await downloadDirect(mediaUrl);
    response.writeHead(200, {
      'Content-Type': 'application/octet-stream',
      'Content-Length': String(audio.length),
      'Cache-Control': 'no-store',
    });
    response.end(audio);
  } catch (error) {
    const status = error && error.status ? error.status : 502;
    sendJson(response, status, error instanceof Error ? error.message : 'Helper failed.');
  }
}

function downloadYouTube(ytDlp, mediaUrl) {
  return new Promise((resolve, reject) => {
    const child = spawn(
      ytDlp,
      [
        '--no-playlist',
        '--quiet',
        '--no-warnings',
        '--no-progress',
        '-f',
        'bestaudio[ext=m4a]/bestaudio[ext=mp3]/bestaudio/best',
        '--max-filesize',
        '40M',
        '-o',
        '-',
        mediaUrl,
      ],
      { stdio: ['ignore', 'pipe', 'pipe'] },
    );
    const stdout = [];
    const stderr = [];
    let total = 0;
    let settled = false;
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      finish(reject, Object.assign(new Error('yt-dlp timed out after 60s.'), { status: 504 }));
    }, 60_000);
    const finish = (fn, value) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      fn(value);
    };
    child.stdout.on('data', (chunk) => {
      total += chunk.length;
      if (total > MAX_BYTES) {
        child.kill('SIGKILL');
        finish(reject, Object.assign(new Error('That audio is over 40 MB.'), { status: 413 }));
        return;
      }
      stdout.push(chunk);
    });
    child.stderr.on('data', (chunk) => {
      if (stderr.length < 8) stderr.push(chunk);
    });
    child.on('error', (error) => {
      if (error.code === 'ENOENT') {
        finish(
          reject,
          Object.assign(
            new Error('yt-dlp is not installed. Install it and restart the helper. Direct file URLs still work.'),
            { status: 501 },
          ),
        );
        return;
      }
      finish(reject, Object.assign(error, { status: 502 }));
    });
    child.on('close', (code) => {
      if (settled) return;
      if (code !== 0) {
        const detail = Buffer.concat(stderr).toString('utf8').trim().slice(0, 400);
        finish(reject, Object.assign(new Error(detail || `yt-dlp exited with status ${code}.`), { status: 502 }));
        return;
      }
      const audio = Buffer.concat(stdout);
      if (audio.length < 16) {
        finish(reject, Object.assign(new Error('yt-dlp did not return any audio.'), { status: 502 }));
        return;
      }
      finish(resolve, audio);
    });
  });
}

async function downloadDirect(mediaUrl) {
  let response;
  try {
    response = await fetch(mediaUrl, { redirect: 'follow', signal: AbortSignal.timeout(30_000) });
  } catch (error) {
    throw Object.assign(new Error(error instanceof Error ? error.message : 'Could not fetch that URL.'), { status: 502 });
  }
  if (!response.ok) {
    throw Object.assign(new Error(`Upstream responded with HTTP ${response.status}.`), { status: 502 });
  }
  const declared = Number(response.headers.get('content-length') || 0);
  if (declared > MAX_BYTES) throw Object.assign(new Error('That audio is over 40 MB.'), { status: 413 });
  const data = Buffer.from(await response.arrayBuffer());
  if (data.length > MAX_BYTES) throw Object.assign(new Error('That audio is over 40 MB.'), { status: 413 });
  if (data.length < 16) throw Object.assign(new Error('The response was empty.'), { status: 502 });
  return data;
}

function setCors(response) {
  response.setHeader('Access-Control-Allow-Origin', '*');
  response.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  response.setHeader('Access-Control-Allow-Headers', '*');
}

function sendJson(response, status, error) {
  const body = JSON.stringify({ error });
  response.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store',
  });
  response.end(body);
}

const direct = process.argv[1] ? import.meta.url === pathToFileURL(process.argv[1]).href : false;
if (direct) {
  const helper = await startHelper();
  console.log(`Audio helper listening on http://${helper.host}:${helper.port}`);
}
