import { defineConfig } from 'vite';
import { svelte } from '@sveltejs/vite-plugin-svelte';

export default defineConfig({
  plugins: [svelte()],
  base: './',
  build: { target: 'es2022', sourcemap: true },
  // Développement : autoriser la lecture des exemples officiels (dossier sources/, jamais publié)
  server: { fs: { allow: ['.', '../sources', 'C:/Users/thelio/Documents/r&pport/sources'] } },
  test: {
    include: ['src/**/*.test.ts', 'tests/**/*.test.ts'],
    environment: 'node',
  },
});
