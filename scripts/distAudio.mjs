/**
 * Fail the build when a recording is copied into `dist/`.
 *
 * The allowlist is relative paths under `dist/` using forward slashes.
 * Only a sample this repo generates may be added. A recorded performance
 * does not belong here, even if the file was renamed.
 */
import { readdir } from 'node:fs/promises';
import { relative, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');

/** Generated samples that may ship. Empty while the page synthesizes its demo. */
export const ALLOWED_DIST_MP3 = new Set([]);

export function unexpectedMp3s(relativePaths, allow = ALLOWED_DIST_MP3) {
  return relativePaths
    .map((rel) => rel.split('\\').join('/'))
    .filter((rel) => rel.toLowerCase().endsWith('.mp3') && !allow.has(rel));
}

export async function listDistMp3s(distDir) {
  const found = [];
  await walk(distDir, distDir, found);
  return found;
}

async function walk(distDir, dir, found) {
  let entries;
  try {
    entries = await readdir(dir, { withFileTypes: true });
  } catch (error) {
    if (error && error.code === 'ENOENT' && dir === distDir) {
      throw new Error('dist/ does not exist. Run the Vite build first.');
    }
    throw error;
  }
  for (const entry of entries) {
    const full = resolve(dir, entry.name);
    if (entry.isDirectory()) await walk(distDir, full, found);
    else if (entry.isFile() && entry.name.toLowerCase().endsWith('.mp3')) {
      found.push(relative(distDir, full).split('\\').join('/'));
    }
  }
}

async function main() {
  const distDir = resolve(root, 'dist');
  const found = await listDistMp3s(distDir);
  const blocked = unexpectedMp3s(found);
  if (blocked.length > 0) {
    console.error('These .mp3 files are not on the generated-sample allowlist:');
    for (const rel of blocked) console.error(`  dist/${rel}`);
    console.error('Recordings must not be published. Add only a synthesized sample to ALLOWED_DIST_MP3.');
    process.exit(1);
  }
  if (found.length === 0) console.log('No .mp3 files in dist/.');
  else console.log(`Allowed .mp3 files in dist/: ${found.join(', ')}`);
}

const invoked = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (invoked) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  });
}
