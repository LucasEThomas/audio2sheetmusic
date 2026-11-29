import { describe, expect, it } from 'vitest';
import { classifyUrl, helperRequestUrl } from '../src/audio/import';

describe('url import', () => {
  it('recognizes YouTube links and ordinary files', () => {
    expect(classifyUrl('https://www.youtube.com/watch?v=dQw4w9WgXcQ')).toMatchObject({
      kind: 'youtube',
      videoId: 'dQw4w9WgXcQ',
    });
    expect(classifyUrl('https://youtu.be/dQw4w9WgXcQ?t=12')).toMatchObject({
      kind: 'youtube',
      videoId: 'dQw4w9WgXcQ',
    });
    expect(classifyUrl('https://www.youtube.com/shorts/abcdefghijk')).toMatchObject({
      kind: 'youtube',
      videoId: 'abcdefghijk',
    });
    expect(classifyUrl('https://music.youtube.com/watch?v=abcdefghijk&list=abc')).toMatchObject({
      kind: 'youtube',
      videoId: 'abcdefghijk',
    });
    expect(classifyUrl('https://example.com/takes/fiddle.mp3')).toMatchObject({
      kind: 'direct',
      url: 'https://example.com/takes/fiddle.mp3',
    });
  });

  it('rejects pages that are not audio and not a video id', () => {
    expect(classifyUrl('not a url').kind).toBe('invalid');
    expect(classifyUrl('javascript:alert(1)').kind).toBe('invalid');
    expect(classifyUrl('https://www.youtube.com/feed/library').kind).toBe('invalid');
  });

  it('points the helper at the media url', () => {
    expect(helperRequestUrl('http://127.0.0.1:8787', 'https://youtu.be/dQw4w9WgXcQ')).toBe(
      'http://127.0.0.1:8787/?url=https%3A%2F%2Fyoutu.be%2FdQw4w9WgXcQ',
    );
  });
});
