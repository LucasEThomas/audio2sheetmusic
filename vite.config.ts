import { cpSync, mkdirSync, readdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { defineConfig, type Plugin } from 'vitest/config';

const require = createRequire(import.meta.url);

/** Copies the Basic Pitch weights and the TF.js WASM binaries into `public/`, which Vite serves and emits into `dist/`. */
function vendorLocalModels(): Plugin {
  const copy = () => {
    const basicPitch = path.dirname(require.resolve('@spotify/basic-pitch/package.json'));
    const wasmPkg = path.dirname(require.resolve('@tensorflow/tfjs-backend-wasm/package.json'));
    const modelOut = path.resolve('public/models/basic-pitch');
    const wasmOut = path.resolve('public/vendor/tfjs');
    mkdirSync(modelOut, { recursive: true });
    mkdirSync(wasmOut, { recursive: true });
    cpSync(path.join(basicPitch, 'model'), modelOut, { recursive: true });
    for (const file of readdirSync(path.join(wasmPkg, 'dist'))) {
      if (file.endsWith('.wasm')) cpSync(path.join(wasmPkg, 'dist', file), path.join(wasmOut, file));
    }
  };
  return {
    name: 'vendor-local-models',
    buildStart: copy,
    configureServer() {
      copy();
    },
  };
}

export default defineConfig({
  base: './',
  plugins: [vendorLocalModels()],
  worker: { format: 'es' },
  build: {
    target: 'es2022',
    sourcemap: true,
    chunkSizeWarningLimit: 1500,
  },
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
  },
});
