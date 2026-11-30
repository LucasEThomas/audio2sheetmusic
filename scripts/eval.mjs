/**
 * Score the in-browser transcriber against the synthesized clips, and against
 * a private fiddle clip when it is on disk. Serves nothing itself: start
 * `npm run preview` first.
 *
 *   npm run build && npm run preview
 *   npm run eval
 *   npm run eval -- --long   # also time local-samples/whole_song.mp3 when present
 *
 * The fiddle clip is read from `local-samples/short_fiddle_part.mp3` (gitignored).
 * If that file is missing, the fiddle score is skipped and the synthesized
 * clips still run. Neither recording is part of the site.
 */
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const chrome = process.env.CHROME_PATH ?? '/usr/bin/google-chrome-stable';
const base = process.env.EVAL_URL ?? 'http://127.0.0.1:4173/';
const longOnly = process.argv.includes('--long-only');
const long = longOnly || process.argv.includes('--long');
const fiddlePath = resolve(root, 'local-samples/short_fiddle_part.mp3');
const longPath = resolve(root, 'local-samples/whole_song.mp3');

const fiddleBytes = await readOptional(fiddlePath);
if (fiddleBytes) console.log(`Using ${fiddlePath} (${fiddleBytes.length} bytes).`);
else console.log('local-samples/short_fiddle_part.mp3 is absent; the fiddle clip will be skipped.');

const browser = await puppeteer.launch({
  executablePath: chrome,
  headless: true,
  args: ['--no-sandbox', '--disable-dev-shm-usage', '--enable-precise-memory-info'],
});

try {
  if (!longOnly) {
    const page = await browser.newPage();
    page.setDefaultTimeout(180000);
    await page.evaluateOnNewDocument((encoded) => {
      globalThis.__localFiddleMp3 = encoded;
    }, fiddleBytes ? fiddleBytes.toString('base64') : null);
    await page.goto(`${base}?eval=1`, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(
      () => document.documentElement.dataset.eval || document.documentElement.dataset.evalError,
      { timeout: 180000 },
    );
    const error = await page.$eval('html', (element) => element.dataset.evalError ?? '');
    if (error) throw new Error(error);
    const raw = await page.$eval('html', (element) => element.dataset.eval ?? '');
    const report = JSON.parse(raw);
    printReport(report);
    const outDir = await mkdtemp(resolve(tmpdir(), 'a2s-eval-'));
    const outFile = resolve(outDir, 'report.json');
    await writeFile(outFile, JSON.stringify(report, null, 2));
    console.log(`\nWrote ${outFile}`);
    await page.close();
  }

  if (long) await timeLongFile(browser);
} finally {
  await browser.close();
}

function printReport(report) {
  if (report.skipped?.length) console.log(`Skipped: ${report.skipped.join(', ')}`);
  const header = ['clip', 'voices', 'chords', 'tol', 'prec', 'recall', 'f1', 'match', 'ref', 'hyp'];
  const rows = [header];
  for (const clip of report.clips) {
    for (const score of clip.scores) {
      rows.push([
        clip.name,
        String(clip.voiceCount),
        String(clip.chordCount),
        score.onsetToleranceSec.toFixed(2),
        score.precision.toFixed(3),
        score.recall.toFixed(3),
        score.f1.toFixed(3),
        String(score.matches),
        String(score.referenceCount),
        String(score.hypothesisCount),
      ]);
    }
  }
  const widths = header.map((_, index) => Math.max(...rows.map((row) => row[index].length)));
  for (const row of rows) {
    console.log(row.map((cell, index) => cell.padEnd(widths[index])).join('  '));
  }
}

async function readOptional(file) {
  try {
    return await readFile(file);
  } catch (error) {
    if (error && error.code === 'ENOENT') return null;
    throw error;
  }
}

async function timeLongFile(browser) {
  const file = longPath;
  const present = await readOptional(file);
  if (!present) {
    console.log('Skipping the long timing run: local-samples/whole_song.mp3 is absent.');
    return;
  }
  const page = await browser.newPage();
  page.setDefaultTimeout(300000);
  await page.goto(base, { waitUntil: 'domcontentloaded' });
  await page.evaluate(() => {
    const blob = new Blob(
      ['setInterval(() => postMessage(1), 100)'],
      { type: 'text/javascript' },
    );
    const worker = new Worker(URL.createObjectURL(blob));
    const gaps = [];
    let last = performance.now();
    worker.onmessage = () => {
      const now = performance.now();
      gaps.push(now - last);
      last = now;
    };
    window.__pingGaps = gaps;
  });
  const input = await page.$('#file');
  if (!input) throw new Error('Missing file input');
  await page.evaluate(() => {
    window.__pingGaps.length = 0;
  });
  const started = Date.now();
  await input.uploadFile(file);
  await page.waitForFunction(
    () => {
      const status = document.getElementById('status')?.textContent ?? '';
      return /\d+ notes/.test(status) || document.getElementById('status')?.classList.contains('error');
    },
    { timeout: 300000 },
  );
  const elapsed = (Date.now() - started) / 1000;
  const status = await page.$eval('#status', (element) => element.textContent ?? '');
  if (status && page && (await page.$eval('#status', (element) => element.classList.contains('error')))) {
    throw new Error(status);
  }
  await page.waitForSelector('#staff[data-ready="1"]', { timeout: 180000 });
  const drawMs = await page.$eval('#staff', (element) => element.dataset.drawMs ?? '');
  await page.$eval('#seek', (element) => {
    element.value = '500';
    element.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await new Promise((resolveDelay) => setTimeout(resolveDelay, 400));
  const scrollTop = await page.$eval('#staff', (element) => element.scrollTop);
  const memory = await page.evaluate(() => {
    const heap = performance.memory;
    return heap ? { used: heap.usedJSHeapSize, total: heap.totalJSHeapSize } : null;
  });
  const marks = await page.evaluate(() =>
    performance.getEntriesByType('mark').filter((entry) => entry.name.startsWith('a2s-')).map((entry) => ({
      name: entry.name,
      ms: Math.round(entry.startTime),
    })),
  );
  const ping = await page.evaluate(() => {
    const gaps = window.__pingGaps;
    const sorted = [...gaps].sort((a, b) => a - b);
    const over500 = gaps.filter((gap) => gap > 500).length;
    return {
      maxMs: Math.round(Math.max(0, ...gaps)),
      medianMs: Math.round(sorted[Math.floor(sorted.length / 2)] ?? 0),
      over500ms: over500,
      samples: gaps.length,
    };
  });
  console.log(
    JSON.stringify(
      {
        file: 'local-samples/whole_song.mp3',
        seconds: Number(elapsed.toFixed(1)),
        status,
        staffDrawMs: Number(drawMs),
        staffScrollTopAfterSeek: scrollTop,
        marks,
        maxMainThreadGap: ping,
        heap: memory,
      },
      null,
      2,
    ),
  );
}
