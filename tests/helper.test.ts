import http from 'node:http';
import { afterEach, describe, expect, it } from 'vitest';
import { isYouTubeUrl, startHelper } from '../optional/audio-helper/server.mjs';
import { isAllowedMediaHost, pickAudioFormat, youtubeVideoId } from '../optional/youtube-worker/worker.js';

const servers: Array<{ close: () => Promise<void> }> = [];

afterEach(async () => {
  await Promise.all(servers.splice(0).map((server) => server.close()));
});

describe('local audio helper', () => {
  it('recognizes YouTube hosts', () => {
    expect(isYouTubeUrl('https://www.youtube.com/watch?v=dQw4w9WgXcQ')).toBe(true);
    expect(isYouTubeUrl('https://example.com/a.mp3')).toBe(false);
  });

  it('proxies a direct file and explains a missing yt-dlp', async () => {
    const file = Buffer.from('not-really-audio-but-long-enough');
    const origin = await listen((response) => {
      response.writeHead(200, { 'Content-Type': 'audio/mpeg' });
      response.end(file);
    });
    const helper = await startHelper({ port: 0, ytDlp: '/bin/does-not-exist-yt-dlp' });
    servers.push(closer(helper.server));

    const proxied = await fetch(`http://127.0.0.1:${helper.port}/?url=${encodeURIComponent(`${origin}/clip.mp3`)}`);
    expect(proxied.status).toBe(200);
    expect(Buffer.from(await proxied.arrayBuffer())).toEqual(file);

    const youtube = await fetch(
      `http://127.0.0.1:${helper.port}/?url=${encodeURIComponent('https://www.youtube.com/watch?v=dQw4w9WgXcQ')}`,
    );
    expect(youtube.status).toBe(501);
    const body = (await youtube.json()) as { error: string };
    expect(body.error).toMatch(/yt-dlp/);
  });
});

describe('youtube worker parsing', () => {
  it('prefers a direct audio url and refuses signed-only responses', () => {
    expect(youtubeVideoId('https://www.youtube.com/watch?v=abcdefghijk')).toBe('abcdefghijk');
    expect(youtubeVideoId('https://example.com/a.mp3')).toBeNull();
    const picked = pickAudioFormat({
      playabilityStatus: { status: 'OK' },
      streamingData: {
        adaptiveFormats: [
          { mimeType: 'video/mp4', bitrate: 800000, url: 'https://rr1---sn.googlevideo.com/video' },
          { mimeType: 'audio/webm; codecs="opus"', bitrate: 70000, url: 'https://rr1---sn.googlevideo.com/low' },
          { mimeType: 'audio/mp4; codecs="mp4a.40.2"', bitrate: 128000, url: 'https://rr1---sn.googlevideo.com/high' },
        ],
      },
    });
    expect(picked.url).toBe('https://rr1---sn.googlevideo.com/high');
    expect(
      pickAudioFormat({
        playabilityStatus: { status: 'OK' },
        streamingData: { adaptiveFormats: [{ mimeType: 'audio/mp4', signatureCipher: 's=abc&url=https%3A%2F%2Fx' }] },
      }).error,
    ).toMatch(/signed/);
    expect(pickAudioFormat({ playabilityStatus: { status: 'LOGIN_REQUIRED', reason: 'Sign in' } }).error).toMatch(/LOGIN_REQUIRED/);
    expect(isAllowedMediaHost('https://rr3---sn-abc.googlevideo.com/videoplayback?id=1')).toBe(true);
    expect(isAllowedMediaHost('https://example.com/audio.mp3')).toBe(false);
  });
});

function listen(respond: (response: http.ServerResponse) => void): Promise<string> {
  const server = http.createServer((_request, response) => respond(response));
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      const port = typeof address === 'object' && address ? address.port : 0;
      servers.push(closer(server));
      resolve(`http://127.0.0.1:${port}`);
    });
  });
}

function closer(server: http.Server): { close: () => Promise<void> } {
  return {
    close: () =>
      new Promise((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()));
      }),
  };
}
