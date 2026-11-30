# Audio to sheet music

A browser app that loads a recording, draws a log-frequency spectrogram, transcribes the audio on the device, and renders the notes on a staff. Nothing here calls a remote transcription API. The model is Spotify Basic Pitch, running in a Web Worker on TensorFlow.js (WASM). Its weights and the WASM runtime are files this site serves.

Pitch is still a guess. The spectrogram is where you fix it: drag a box when a note is a semitone off, a little late, or the wrong length. The staff can hold a chord and a second voice, and you can download MIDI or MusicXML.

The 2016 prototype loaded VexFlow through a jspm `System` loader that was never committed, so the page died with `System is not defined`. A live `AnalyserNode` painted the spectrogram while the file played, and the staff was a separate hardcoded staff. Those paths are gone.

## Run it

```bash
npm install
npm run dev
```

`npm test` runs the unit tests. `npm run build` typechecks and writes a static site to `dist/`, including `dist/models/basic-pitch/` and `dist/vendor/tfjs/`. `npm run preview` serves that build.

Open the dev server. A short synthesized melody loads, the spectrogram draws, and transcription starts on its own. The first run fetches the model (about 700 KB of weights) and the WASM engine (about 370 KB) from this site. After that they stay in the browser cache. TensorFlow.js itself is a separate script that loads only when transcription starts, not with the first paint.

Space toggles playback. Arrow keys nudge the selected note, or seek when nothing is selected. Shift plus left or right changes the selected note's length. Ctrl or Command+Z undoes an edit. The same list is under Keyboard shortcuts on the page.

`npm run eval` scores the transcriber. Build and start the preview first (`npm run build && npm run preview`), then in another terminal run `npm run eval`. It drives headless Chrome against the preview and prints onset-and-pitch precision and recall for three synthesized takes, plus a fast trill scored at the defaults and at the Fast / ornaments preset. If `local-samples/short_fiddle_part.mp3` is present it scores that clip too; if the file is missing, that clip is skipped. `npm run eval -- --long` times `local-samples/whole_song.mp3` when that file is present and skips the timing when it is not. Both paths are gitignored. The site does not serve them.

## What works

- A Sample melody button that synthesizes a short original phrase with double-stops, plus a Double-stop button that synthesizes A4 and E5 together. No recorded audio is bundled.
- Choosing a local audio file, or dropping one on the page. The browser decodes it with `decodeAudioData` (MP3, WAV, OGG, FLAC, M4A, and the other formats that browser supports).
- Importing a direct audio URL with `fetch`. If the host does not send CORS headers, the page says so instead of failing silently.
- Play, pause, and seek. The time ruler under the spectrogram seeks. The playhead moves with playback, and the note under it is highlighted on the spectrogram and on the staff. On a long score the staff scrolls to the system that contains the playhead.
- Play notes synthesizes the transcribed pitches in the browser with oscillators. Listen can be the recording, the notes, or both, with a balance control. Nothing is fetched from a soundfont server.
- Speed from 0.25× to 1.5×, with 0.5× and 0.75× presets. The recording keeps its pitch (`preservesPitch` on the audio element). The notes stay at the written pitch and stretch in time. The playhead and the staff highlight follow the position in the recording.
- An offline STFT of the whole decoded buffer. The vertical axis is semitones from F3 to C8. Amber lines mark the open strings G, D, A, and E. Time runs left to right. Long files scroll.
- Transcription with Basic Pitch. Each detected pitch is a note with a MIDI number, a start, a duration, and the model's amplitude as confidence and velocity. Onset threshold, frame threshold, and minimum length re-read the saved model output, so moving a slider does not run the network again. Minimum length goes down to 20 ms. Default and Fast / ornaments presets fill the three controls (fast is onset 0.25, frame 0.15, minimum 25 ms). If you have edited the notes, those controls wait for Apply settings instead of wiping the edits.
- Cleanup on that same saved output. Weak upper partials (octave, twelfth, two octaves, and a few higher harmonics) and semitone neighbors are dropped. So are lower partials, short sympathetic rings, and reverb tails. A second voice is kept when the notes are a real double-stop (they start together, at a consonant interval, with similar length and strength) or a genuine drone (long, and not just a harmonic of the moving line). Notes of the same pitch that are split by a few dozen milliseconds are merged, unless a different pitch sounds in the gap, so a trill stays a trill. Notes down to about 20 ms are kept. G3 and up is optional.
- A tempo estimate from the gaps between note starts, and a key estimate from the pitch classes. Both are written into the staff controls and can be overridden. Meter is 4/4, 3/4, 2/4, or 6/8.
- Editing on the spectrogram. Drag a box horizontally to move it in time and vertically to change pitch; it snaps to a semitone. Drag either edge to resize. Click empty space to add a note (drag to set its length). Delete removes the selection. Undo and redo keep the last 100 edits. The staff redraws when the edit is committed.
- A staff drawn with VexFlow 5 in one or two voices. The grid is fine enough for 32nd and 64th notes, and three even attacks on a triplet grid are written as a tuplet. Short notes are not rounded up to a 16th. Notes struck together, with similar lengths, are a chord. A note that keeps sounding under the tune is a second voice, tied across beats and barlines, with rests filling the gaps. Meter is 4/4, 3/4, 2/4, or 6/8. Scientific pitch names (C4, F#5) sit on the noteheads. The Note names checkbox hides them. An edit redraws the names. Several systems wrap on a wide page, and the staff panel scrolls.
- Download MIDI (the spectrogram times, plus the chosen tempo, meter, and key) and MusicXML 3.1 (the same voices as the staff).
- Record from the microphone, then transcribe that take. It is not a live stream.

## Transcription quality

Checked in headless Chrome against the production build, with the model and WASM loaded from the preview server.

The defaults are unchanged: onset 0.5, frame 0.3, minimum length 128 ms, ghost suppression on, G3 and up. They were not retuned to chase one clip. The synthesized takes below are exact at those defaults, so there was nothing to gain by moving a threshold.

A private fiddle clip can be scored from `local-samples/short_fiddle_part.mp3`. That recording is not in this repository and is not published. Scored locally at the defaults it is 30 notes, no chords, and one voice, in B minor at 120 BPM. The held E4 and the other lower partials that used to make a second voice are gone. The staff is a single line. Against a reference transcribed from the strongest spectral peak in the fiddle range (23 notes, one hand edit where vibrato had split an F#5), onset-and-pitch recall is 0.870 and precision is 0.667 at a 200 ms onset tolerance (20 of 23 reference notes, 30 hypotheses). At 100 ms recall is 0.348 and precision is 0.267, because this take is legato and the reference onsets sit earlier than the model's. Keeping notes down to 20 ms added one hypothesis and did not change recall: that reference dropped segments under 120 ms. Before this pass the same clip was 29 hypotheses, recall 0.870, precision 0.690. It is still a draft. B minor is the estimate after the lower notes were removed. The key control overrides it. Without the local file, `npm run eval` reports the fiddle clip as skipped and still scores the synthesized takes.

The evaluation also synthesizes three bowed takes (a rolled-off sawtooth, not a stack of sines) and scores them at a 100 ms onset tolerance:

| Clip | Voices | Precision | Recall | F1 |
| --- | --- | --- | --- | --- |
| Melody | 1 | 1.00 | 1.00 | 1.00 |
| Melody over a D4 drone | 2 | 1.00 | 1.00 | 1.00 |
| Three double-stops | 1 (3 chords) | 1.00 | 1.00 | 1.00 |

A synthesized trill and a short run, 22 notes of 35–45 ms, is scored separately. Before short notes were kept, both the default settings and the fast preset retained 3 of the 22 (recall 0.136): the decoder could see more, and cleanup then dropped anything under 80 ms. Afterward, the defaults (minimum 128 ms) keep 4 (recall 0.182). Fast / ornaments (onset 0.25, frame 0.15, minimum 25 ms) keeps 13 of 22 (recall 0.591, precision 1.00). The other nine are still absent from the model output.

The Double-stop button still uses the older A4+E5 tone. It comes back as 9 notes and 1 chord, in one voice, at an estimated 137 BPM. The opening double-stop is kept. Neighboring wobble from that tone is still there to delete on the spectrogram.

A longer private recording can be timed from `local-samples/whole_song.mp3` (`npm run eval -- --long`). It is not in this repository. When that file was timed locally the page's timers were: decode 0.6 s, mono mix 0.1 s, spectrogram about 1.3 s, transcription 32 s including the first model load, staff draw 1.3 s, for a 5:59 file. The run reported 747 notes, 35 chords, and 2 voices, in G major at 120 BPM. Seeking to the middle moved the staff by about 20,500 pixels. The JS heap was about 500 MB and the tab finished. The spectrogram is still capped at 4096 pixels wide, so a long file scrolls instead of allocating a giant bitmap.

Changing the onset, frame, or minimum-length controls replaces the current note list from the saved model output. Undo once to get an edited list back.

## What does not work yet

- More than two simultaneous lines. A third overlapping note is placed in the lower voice and can shorten whatever was already there.
- A real second melody that is not a double-stop or a drone is dropped. The cleanup is aimed at a fiddle take, not a duo.
- Clean engraving. There is no beaming choice beyond what VexFlow does, no pickup-bar detection, and no swing. Ties stop at a system break.
- YouTube, unless you run the optional helper below. A static page cannot download YouTube audio by itself.

Recorded audio is not copied into the site. `npm run build` fails if any `.mp3` outside the generated-sample allowlist in `scripts/distAudio.mjs` shows up in `dist/`. The allowlist is empty: the demo melody is synthesized in the page, so the build publishes no `.mp3` files. The Pages workflow runs the same check.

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

## Where the pieces live

| Piece | File | Contract |
| --- | --- | --- |
| Note list | `src/notation/types.ts` | `NoteEvent`: `pitches` (MIDI, more than one is a chord), `start` and `duration` in seconds, optional `confidence` and `velocity`. |
| Model output | `src/transcribe/decode.ts` | Basic Pitch frames and onsets become that note list. One pitch per event. |
| Inference | `src/transcribe/worker.ts` | WASM graph model. Weights from `models/basic-pitch/model.json` on this origin. |
| Staff projection | `src/notation/quantize.ts` | `buildVoices` writes chords and a second voice. The grid resolves 64th notes and triplet groups. |
| Cleanup | `src/transcribe/cleanup.ts` | Harmonic and neighbor suppression, fragment merge, G3 filter. |
| Export | `src/notation/musicxml.ts`, `src/notation/midi.ts` | MusicXML matches the staff. MIDI keeps the edited times. |
| Editing | `src/transcribe/edit.ts` | Move, resize, add, delete, undo, redo. The spectrogram calls these. |
| Staff | `src/notation/staff.ts` | Draws one or two voices from `buildVoices`. |
| Spectrogram scale | `src/spectrogram/scale.ts` | `timeToX`, `xToTime`, `midiToY`, `yToMidi`. Note boxes use these. |

Basic Pitch is Apache-2.0, Copyright 2022 Spotify AB. The windowing in the worker follows that library so the bundled graph sees the tensors it was trained on.

## Advertising

One display ad sits in a horizontal banner under the title and above the controls. It scrolls with the page. It is a single AdSense unit: no Auto ads, no popup, no sticky bar. The frame is 90px tall on a wide window and 50px on a narrow one, before a creative arrives, so the page does not jump.

`VITE_ADS_ENABLED=true` or `false` forces the slot on or off. With the variable unset, `npm run build` turns it on and `npm run dev` and `npm test` leave it off. The unit id constant is `AD_SLOT_ID` in `src/ads/config.ts`. It is still `TODO`, so the banner reserves the space and does not request a creative until that id is a real AdSense unit.

The AdSense script is inserted with `async` after the page is interactive and after transcription is idle. It loads on the main page, not in the transcription worker, and a failure there does not stop the model. `public/ads.txt` is copied to the site root.

Visitors whose timezone or language looks like the EU, EEA, or UK get a short choice under that banner before a personalized ad. Accept stores `accepted` in `localStorage` (`audio2sheet.ad-consent`). Reject stores `rejected` and requests a non-personalized ad (`requestNonPersonalizedAds`). Ad preferences in the footer opens the choice again. The privacy note on the page describes the AdSense cookie.

## GitHub Pages

The workflow `.github/workflows/pages.yml` runs tests, builds with Vite `base: './'` (so the site works in a project subdirectory), checks that the model weights and WASM binaries are in `dist/`, checks that `dist/ads.txt` is the AdSense record, checks that no unlisted `.mp3` was emitted, and deploys `dist/` to Pages on every push to `master`.

Before the first deploy, in the repository settings:

1. Open **Settings → Pages**.
2. Set **Build and deployment → Source** to **GitHub Actions**.
3. Merge to `master` (or run the workflow by hand). If the `github-pages` environment asks for approval, approve it.

The site URL will look like `https://<user>.github.io/audio2sheetmusic/`. Pages has to be available for this repository (a private repository needs a plan that includes Pages). No API key or server is required for the static site. YouTube keeps working only for someone running the helper on their own machine.

`.npmrc` sets `legacy-peer-deps=true` because `@spotify/basic-pitch` still declares TensorFlow.js 3, while this app runs the model on TensorFlow.js 4.22. The note decoder is the only import from that package, and it does not load TensorFlow.
