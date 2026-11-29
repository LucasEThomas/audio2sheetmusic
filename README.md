# Audio to sheet music

A browser app that loads a recording, draws a log-frequency spectrogram of the whole file, and renders a note list on a staff. This is milestone 1: the shell later milestones plug into. Nothing here calls a remote transcription API. Pitch detection, editing, and export are not in this version.

The 2016 prototype loaded VexFlow through a jspm `System` loader that was never committed, so the page died with `System is not defined`. A live `AnalyserNode` painted the spectrogram while the file played, and the staff was a separate hardcoded staff. Those paths are gone.

## Run it

```bash
npm install
npm run dev
```

`npm test` runs the unit tests. `npm run build` typechecks and writes a static site to `dist/`. `npm run preview` serves that build.

Open the dev server and press Play. Autoplay is blocked until that click. Space toggles playback. Arrow keys nudge the playhead. Click or drag the spectrogram to seek.

## What works

- The bundled `short_fiddle_part.mp3` sample (about 9 seconds).
- Choosing a local audio file, or dropping one on the page. The browser decodes it with `decodeAudioData` (MP3, WAV, OGG, FLAC, M4A, and the other formats that browser supports).
- Importing a direct audio URL with `fetch`. If the host does not send CORS headers, the page says so instead of failing silently.
- Play, pause, and seek, including a playhead on the spectrogram.
- An offline STFT of the whole decoded buffer (not a scrolling live analyser). The vertical axis is semitones from F3 to C8, which covers the violin from just under the open G string through the harmonics above the fingerboard. Amber lines mark the open strings G, D, A, and E. Black-key bands make the axis a piano roll. Time runs left to right and stays aligned with playback.
- A staff drawn with VexFlow 5 from a note list. A note has one or more MIDI pitches, a start time, and a duration. Several pitches are a chord, so double-stops render. The notes on screen are a demo in D major. They are not a transcription of the sample. The current note is highlighted while the file plays.

## What does not work yet

- Pitch detection. Nothing listens to the audio and writes notes.
- Editing notes, by clicking the spectrogram or otherwise. The spectrogram does report the time and pitch under the cursor, and the same scale functions are what a later editor should call.
- MusicXML, MIDI, or PDF export.
- YouTube, unless you run the optional helper below. A static page cannot download YouTube audio by itself.

`legacy/whole_song.mp3` is the old longer recording. It is not copied into the site. The Pages workflow fails the build if that file shows up in `dist/`.

## YouTube and other blocked URLs

Checked against YouTube's Innertube player endpoint on 29 Nov 2026, from this environment, with the public web API key and the IOS, ANDROID, and WEB clients. Every client answered `LOGIN_REQUIRED` / "Sign in to confirm you're not a bot" and returned no streams.

A page cannot work around that on its own:

- `youtube.com`, `youtu.be`, and `googlevideo.com` do not send `Access-Control-Allow-Origin`, so `fetch` cannot read the response.
- Even a CORS proxy is not enough. Stream URLs are signed, expire, and often require a proof-of-origin token. The signature algorithm lives in the player script and changes.
- The YouTube IFrame player can play a video. It cannot hand the samples to Web Audio, so there is nothing to decode or to draw.

Direct audio URLs are different. The page fetches those itself. Success depends on the host. A file on a server that sends `Access-Control-Allow-Origin: *` (or this site's origin) loads. A file on a host that does not will show the CORS explanation.

### Optional local helper

This is the path that actually works for YouTube, on a machine where `yt-dlp` is installed. It binds to `127.0.0.1` only. Do not put it on a public port: it downloads whatever URL the page asks for.

```bash
# https://github.com/yt-dlp/yt-dlp
node optional/audio-helper/server.mjs
```

It listens on `http://127.0.0.1:8787`. Paste that address into "YouTube and blocked URLs" on the page. The value is remembered in `localStorage`.

- A YouTube link is passed to `yt-dlp`, preferring m4a or mp3, capped at 40 MB.
- Any other `http(s)` URL is fetched by the helper, which is the fallback when a direct file is blocked by CORS.
- If `yt-dlp` is missing, YouTube imports fail with a clear error and direct URLs still work.

Then import the YouTube link again. The helper is not started by the static site, and GitHub Pages does not run it.

### Optional Cloudflare Worker

`optional/youtube-worker/` is a Worker that only accepts YouTube links, asks the player API for a direct audio URL, and proxies that host (`*.googlevideo.com`). It refuses every other host, so it is not an open proxy.

```bash
cd optional/youtube-worker
npx wrangler deploy
```

Paste the worker URL into the same helper field. Treat this as best-effort. YouTube often answers datacenter IPs with the bot check above, and signed URLs are returned as an error instead of being deciphered. When that happens the page shows the worker's message. Use the local helper.

## Where later milestones plug in

| Piece | File | Contract |
| --- | --- | --- |
| Note list | `src/notation/types.ts` | `NoteEvent`: `pitches` (MIDI, more than one is a chord), `start` and `duration` in seconds. A transcriber should return these. |
| Staff | `src/notation/staff.ts` | Draws a `Score`. The current quantizer (`src/notation/quantize.ts`) snaps to sixteenths at the score tempo and is the piece the quantization milestone should replace. |
| Spectrogram scale | `src/spectrogram/scale.ts` | `timeToX`, `xToTime`, `midiToY`, `yToMidi`, `freqToY`, `yToFreq`. Click editing should call these. y grows downward. |
| Spectrogram view | `src/spectrogram/view.ts` | `mapping()` exposes that scale for the current file. Clicks already seek. |
| STFT | `src/spectrogram/analyze.ts`, `worker.ts` | Offline spectrogram in a worker. A local model such as Basic Pitch via TensorFlow.js belongs in another worker next to this one, with weights hosted as static files. It needs to support polyphony. |
| Playback | `src/audio/player.ts` | One `AudioContext`, `decodeAudioData`, play / pause / seek. |

The page is plain TypeScript. The spectrogram and the audio graph are imperative, and the note list is a plain array, so a UI framework can wrap this later if the editor wants one. Nothing here requires one yet.

## GitHub Pages

The workflow `.github/workflows/pages.yml` runs tests, builds with Vite `base: './'` (so the site works in a project subdirectory), and deploys `dist/` to Pages on every push to `master`.

Before the first deploy, in the repository settings:

1. Open **Settings → Pages**.
2. Set **Build and deployment → Source** to **GitHub Actions**.
3. Merge to `master` (or run the workflow by hand). If the `github-pages` environment asks for approval, approve it.

The site URL will look like `https://<user>.github.io/audio2sheetmusic/`. Pages has to be available for this repository (a private repository needs a plan that includes Pages). No API key or server is required for the static site. YouTube keeps working only for someone running the helper on their own machine.
