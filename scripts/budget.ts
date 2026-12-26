/** Fails when a page would download too much code. Sizes are gzipped, as sent to the browser. Run after a build. */
import fs from 'node:fs';
import path from 'node:path';
import { gzipSync } from 'node:zlib';

const SHARED_KB = 330;
const GAME_KB = 45;

const build = path.resolve(import.meta.dirname, '../dist/build');
const sizes = fs
  .readdirSync(build)
  .filter((name) => name.endsWith('.js'))
  .map((name) => ({ name, kb: gzipSync(fs.readFileSync(path.join(build, name))).length / 1024 }))
  .sort((a, b) => b.kb - a.kb);
const isShared = (name: string) => /^(three|engine|core)-/.test(name);
const shared = sizes.filter(({ name }) => isShared(name)).reduce((sum, { kb }) => sum + kb, 0);
const heavy = sizes.filter(({ name, kb }) => !isShared(name) && kb > GAME_KB);

console.log(`Shared code: ${shared.toFixed(0)} KB of ${SHARED_KB} KB`);
const largest = sizes.find(({ name }) => !isShared(name));
if (largest) console.log(`Largest page: ${largest.name}, ${largest.kb.toFixed(0)} KB of ${GAME_KB} KB`);
if (shared > SHARED_KB || heavy.length > 0) {
  for (const { name, kb } of heavy) console.error(`${name} is ${kb.toFixed(0)} KB`);
  console.error('Over budget');
  process.exit(1);
}
