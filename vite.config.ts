import fs from 'node:fs';
import path from 'node:path';
import { defineConfig } from 'vitest/config';
import { headPlugin } from './build/head-plugin.ts';
import { GAMES } from './src/manifest.ts';

const root = import.meta.dirname;

/** `GAME=<slug>` limits the build to one page, so half-written games cannot break each other's builds. */
const only = process.env.GAME;
const pages = (only ? [only] : ['', ...GAMES.map((game) => game.slug)])
  .map((dir) => path.join(root, dir, 'index.html'))
  .filter((file) => fs.existsSync(file));

export default defineConfig({
  root,
  appType: 'mpa',
  input: pages.filter((file) => fs.existsSync(file)),
  plugins: [headPlugin(root)],
  build: {
    outDir: process.env.OUT_DIR ?? 'dist',
    emptyOutDir: true,
    // Hashed files live apart from public/assets, whose URLs are linked from outside and must not be cached forever.
    assetsDir: 'build',
    target: 'es2023',
    chunkSizeWarningLimit: 1000,
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            { name: 'three', test: /[\\/]node_modules[\\/]three[\\/]/ },
            // What the hub needs before its 3D scene loads. Kept apart so its first load does not pull in three.
            {
              name: 'core',
              test: /[\\/]src[\\/](manifest|engine[\\/](storage|analytics|motion)\.ts)/,
              priority: 1,
            },
            { name: 'engine', test: /[\\/]src[\\/]engine[\\/]/ },
          ],
        },
      },
    },
  },
  test: {
    include: ['src/**/*.test.ts', 'build/**/*.test.ts'],
    // Many tests play whole runs, which takes a busy CI machine several times longer than a laptop.
    testTimeout: 60_000,
  },
});
