import { fileURLToPath } from 'node:url';
import { realpathSync } from 'node:fs';
import { resolve } from 'node:path';
import { readFileSync, writeFileSync } from 'node:fs';
import type { Plugin } from 'vite';

/** Donne au cache hors ligne un nom propre à chaque construction. */
const versionServiceWorker = (): Plugin => ({
  name: 'version-sw',
  apply: 'build',
  closeBundle() {
    const f = resolve('dist/sw.js');
    writeFileSync(f, readFileSync(f, 'utf8').replace('__VERSION__', Date.now().toString(36)));
  },
});
import { defineConfig } from 'vite';
import { svelte } from '@sveltejs/vite-plugin-svelte';

export default defineConfig({
  plugins: [svelte(), versionServiceWorker()],
  base: './',
  // ffmpeg.wasm lance son propre worker : ne pas le pré-empaqueter
  optimizeDeps: { exclude: ['@ffmpeg/ffmpeg', '@ffmpeg/util'] },
  build: { target: 'es2022', sourcemap: true },
  // Développement : autoriser la lecture des exemples officiels (dossier sources/, jamais publié)
  server: { fs: { allow: ['.', '../sources', resolve(realpathSync.native(fileURLToPath(new URL('.', import.meta.url))), '../sources')] } },
  test: {
    include: ['src/**/*.test.ts', 'tests/**/*.test.ts'],
    environment: 'node',
    testTimeout: 30000,
  },
});
